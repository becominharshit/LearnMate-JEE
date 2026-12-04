import { Router, Response } from 'express';
import { AuthenticatedRequest, logStructuredEvent } from '../middleware/authAndSecurity';
import { isFirestoreNotFoundOrUnavailableError } from '../persistence/firestoreAdminStore';
import { createRouteRateLimiter } from '../middleware/rateLimiterAndQuotas';
import {
  cancelUserIngestionJobPersistent,
  createIngestionJob,
  extractYouTubeVideoId,
  fetchAuthorizedYouTubeCaptions,
  fetchInnertubeAndroidCaptions,
  fetchSupadataTranscript,
  fetchYouTubeDataApiMetadata,
  getUserIngestionJobPersistent,
  ingestMaterialSynchronously,
  listUserIngestionJobsPersistent,
  parseSrtVttOrTimestampTranscript,
  persistIngestionRecordAndJob,
  retrieveTopKChunksForStudentPersistent,
  retryUserIngestionJob,
  updateIngestionJob,
  YouTubeChapterCue,
} from '../../services/ingestionJobsService';
import {
  generateWithModelFallback,
  getModelRoutingConfig,
  getValidatedGenAIClient,
} from '../coreStudyEngine';
import { synthesizeStructuredNotesWithGemini } from '../noteSynthesizer';
import { detectJeeSubjectAndChapter } from '../../utils/jeeEngine';

export const ingestionRouter = Router();

const ingestRateLimit = createRouteRateLimiter({
  maxPerMinute: 25,
  keyPrefix: 'ingest',
  errorCode: 'INGEST_RATE_LIMIT',
});

ingestionRouter.use(ingestRateLimit);

ingestionRouter.get('/jobs', async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.userUid!;
  try {
    const jobs = await listUserIngestionJobsPersistent(uid);
    res.json({ uid, jobs });
  } catch (err: any) {
    res.status(err?.statusCode || 503).json({
      errorCode: err?.errorCode || 'PERSISTENCE_UNAVAILABLE',
      message: err?.message || 'Unable to list study ingestion jobs.',
      requestId: req.requestId,
    });
  }
});

ingestionRouter.get('/jobs/:jobId', async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.userUid!;
  const jobId = String(req.params.jobId || '');
  try {
    const job = await getUserIngestionJobPersistent(uid, jobId);
    if (!job) {
      res.status(404).json({
        errorCode: 'JOB_NOT_FOUND',
        message: 'Ingestion job not found for your account.',
        requestId: req.requestId,
      });
      return;
    }
    res.json({ job });
  } catch (err: any) {
    res.status(err?.statusCode || 503).json({
      errorCode: err?.errorCode || 'PERSISTENCE_UNAVAILABLE',
      message: err?.message || 'Unable to load ingestion job.',
      requestId: req.requestId,
    });
  }
});

ingestionRouter.post('/jobs/:jobId/cancel', async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.userUid!;
  const jobId = String(req.params.jobId || '');
  try {
    const job = await cancelUserIngestionJobPersistent(uid, jobId);
    if (!job) {
      res.status(404).json({
        errorCode: 'JOB_NOT_FOUND',
        message: 'Ingestion job not found for your account.',
        requestId: req.requestId,
      });
      return;
    }
    res.json({ job });
  } catch (err: any) {
    res.status(err?.statusCode || 503).json({
      errorCode: err?.errorCode || 'PERSISTENCE_UNAVAILABLE',
      message: err?.message || 'Unable to cancel ingestion job.',
      requestId: req.requestId,
    });
  }
});

ingestionRouter.post('/jobs/:jobId/retry', (req: AuthenticatedRequest, res: Response) => {
  const uid = req.userUid!;
  const jobId = String(req.params.jobId || '');
  const job = retryUserIngestionJob(uid, jobId);
  if (!job) {
    res.status(404).json({
      errorCode: 'JOB_NOT_FOUND',
      message: 'Ingestion job not found for your account.',
      requestId: req.requestId,
    });
    return;
  }
  res.json({ job });
});

// Multi-page PDF / text ingestion with SHA-256 deduplication and persistent chunk indexing
ingestionRouter.post('/document', async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.userUid!;
  const {
    materialId,
    title = 'Untitled Study Material',
    subject,
    chapter,
    sourceType = 'pdf',
    sourceRef = '',
    rawText = '',
  } = req.body || {};

  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    res.status(400).json({
      errorCode: 'EMPTY_DOCUMENT_TEXT',
      message:
        'Extracted document text is empty. For scanned image PDFs, run OCR extraction or paste text notes.',
      requestId: req.requestId,
    });
    return;
  }

  const jobCreated = createIngestionJob({
    uid,
    jobType: sourceType === 'photo' ? 'ocr_scan' : 'pdf_chunk',
    sourceLabel: String(title).slice(0, 140),
  });
  if (!jobCreated.allowed || !jobCreated.job) {
    res.status(429).json({
      errorCode: 'TOO_MANY_ACTIVE_JOBS',
      message: jobCreated.reason || 'Too many concurrent ingestion jobs.',
      requestId: req.requestId,
    });
    return;
  }

  const detected = detectJeeSubjectAndChapter(rawText.slice(0, 4000), String(title));
  const resolvedSubject =
    subject === 'Physics' || subject === 'Chemistry' || subject === 'Mathematics'
      ? subject
      : detected.subject;
  const resolvedChapter =
    typeof chapter === 'string' && chapter.trim() ? chapter.trim() : detected.chapter;

  const { record, deduplicated, job } = ingestMaterialSynchronously({
    uid,
    materialId: typeof materialId === 'string' ? materialId : undefined,
    title: String(title),
    subject: resolvedSubject,
    chapter: resolvedChapter,
    sourceType:
      sourceType === 'pdf' ||
      sourceType === 'photo' ||
      sourceType === 'youtube' ||
      sourceType === 'text' ||
      sourceType === 'drive'
        ? sourceType
        : 'pdf',
    sourceRef: String(sourceRef || title),
    rawText,
    jobId: jobCreated.job.jobId,
  });

  try {
    await persistIngestionRecordAndJob({ uid, record, job });
  } catch (err: any) {
    if (isFirestoreNotFoundOrUnavailableError(err)) {
      logStructuredEvent('warn', 'ingest_document_persistence_degraded', {
        uid: uid.slice(0, 6),
        materialId: record.materialId,
        reason: err?.message || 'Firestore unavailable',
      });
      res.json({
        status: 'INDEXED',
        deduplicated,
        job,
        persistenceDegraded: true,
        material: {
          materialId: record.materialId,
          title: record.title,
          subject: record.subject,
          chapter: record.chapter,
          pageCount: record.pageCount,
          chunksIndexed: record.chunks.length,
          extractionQuality: record.extractionQuality,
          contentHash: record.contentHash,
        },
        chunksPreview: record.chunks.slice(0, 10),
      });
      return;
    }
    res.status(err?.statusCode || 503).json({
      errorCode: err?.errorCode || 'PERSISTENCE_UNAVAILABLE',
      message: err?.message || 'Unable to persist indexed material chunks.',
      requestId: req.requestId,
    });
    return;
  }

  res.json({
    status: 'INDEXED',
    deduplicated,
    job,
    material: {
      materialId: record.materialId,
      title: record.title,
      subject: record.subject,
      chapter: record.chapter,
      pageCount: record.pageCount,
      chunksIndexed: record.chunks.length,
      extractionQuality: record.extractionQuality,
      contentHash: record.contentHash,
    },
    chunksPreview: record.chunks.slice(0, 10),
  });
});

// Top-K retrieval endpoint scoped strictly to the authenticated student
ingestionRouter.post('/retrieve', async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.userUid!;
  const { materialId, query = '', topK = 4, currentPage } = req.body || {};

  try {
    const chunks = await retrieveTopKChunksForStudentPersistent({
      uid,
      materialId: typeof materialId === 'string' ? materialId : undefined,
      query: String(query),
      topK: Number(topK || 4),
      currentPage: typeof currentPage === 'number' ? currentPage : undefined,
    });

    res.json({
      uid,
      materialId: materialId || null,
      chunks,
    });
  } catch (err: any) {
    res.status(err?.statusCode || 503).json({
      errorCode: err?.errorCode || 'PERSISTENCE_UNAVAILABLE',
      message: err?.message || 'Unable to retrieve indexed chunks.',
      requestId: req.requestId,
    });
  }
});

async function runYouTubeExtractionPipeline(params: {
  uid: string;
  videoId: string;
  canonicalUrl: string;
  customTitle?: string;
  cleanTranscript: string;
  jobId?: string;
  asyncMode: boolean;
  requestId?: string;
}): Promise<
  | { ok: true; statusCode: 200; payload: Record<string, unknown> }
  | { ok: false; statusCode: number; errorBody: Record<string, unknown> }
> {
  const {
    uid,
    videoId,
    canonicalUrl,
    customTitle,
    cleanTranscript,
    jobId,
    asyncMode,
    requestId,
  } = params;

  const setJobStage = (progressPct: number, stageMessage: string) => {
    if (jobId) {
      updateIngestionJob(jobId, {
        status: 'running',
        progressPct,
        stageMessage,
      });
    }
  };

  setJobStage(15, 'Fetching video title, duration & chapters...');

  let resolvedTitle =
    typeof customTitle === 'string' && customTitle.trim() ? customTitle.trim() : '';
  let authorName = '';
  let thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  let oembedVerified = false;
  let durationSeconds = 0;
  let chapters: YouTubeChapterCue[] = [];

  const fetchOembedMetadata = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const oembedResp = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
        { signal: controller.signal }
      );
      if (oembedResp.ok) {
        const data = (await oembedResp.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        if (data.title && !resolvedTitle) resolvedTitle = data.title;
        if (data.author_name && !authorName) authorName = data.author_name;
        if (data.thumbnail_url) thumbnailUrl = data.thumbnail_url;
        oembedVerified = true;
      }
    } catch {
      // oEmbed optional
    } finally {
      clearTimeout(timer);
    }
  };

  const [ytApiRes] = await Promise.allSettled([
    fetchYouTubeDataApiMetadata(videoId),
    fetchOembedMetadata(),
  ]);

  if (ytApiRes.status === 'fulfilled' && ytApiRes.value.verified) {
    if (ytApiRes.value.title && !resolvedTitle) resolvedTitle = ytApiRes.value.title;
    if (ytApiRes.value.authorName && !authorName) authorName = ytApiRes.value.authorName;
    if (ytApiRes.value.thumbnailUrl) thumbnailUrl = ytApiRes.value.thumbnailUrl;
    if (ytApiRes.value.durationSeconds) durationSeconds = ytApiRes.value.durationSeconds;
    if (ytApiRes.value.chapters.length > 0) chapters = ytApiRes.value.chapters;
  }

  let parsedSegments = parseSrtVttOrTimestampTranscript(cleanTranscript);
  let extractedVia = 'user_transcript';
  let supadataError: string | undefined;

  if (!cleanTranscript) {
    setJobStage(35, 'Extracting lecture transcript (Supadata & YouTube captions)...');

    // 1. Primary: Supadata Transcript API (handles auto captions + Whisper/AI audio transcription)
    const supadataRes = await fetchSupadataTranscript(canonicalUrl, (msg) =>
      setJobStage(42, msg)
    );
    if (supadataRes.segments.length > 0) {
      parsedSegments = supadataRes.segments;
      extractedVia = 'supadata_transcript';
    } else {
      supadataError = supadataRes.error;

      // 2. Fallback: YouTube Innertube Android API + Watch-page timedtext
      setJobStage(48, 'Checking YouTube Android player caption tracks...');
      const [androidRes, watchRes] = await Promise.allSettled([
        fetchInnertubeAndroidCaptions(videoId),
        Promise.race([
          fetchAuthorizedYouTubeCaptions(videoId),
          new Promise<typeof parsedSegments>((resolve) => setTimeout(() => resolve([]), 4500)),
        ]),
      ]);
      const androidSegs =
        androidRes.status === 'fulfilled' && Array.isArray(androidRes.value)
          ? androidRes.value
          : [];
      const watchSegs =
        watchRes.status === 'fulfilled' && Array.isArray(watchRes.value) ? watchRes.value : [];

      if (androidSegs.length > 0) {
        parsedSegments = androidSegs;
        extractedVia = 'youtube_innertube_captions';
      } else if (watchSegs.length > 0) {
        parsedSegments = watchSegs;
        extractedVia = 'youtube_caption_tracks';
      } else {
        // 3. Final fallback: Gemini multimodal video understanding
        setJobStage(55, 'Analyzing video lecture audio with Gemini AI...');
        try {
          const ai = getValidatedGenAIClient();
          const models = getModelRoutingConfig();
          const geminiTimeoutMs = asyncMode ? 60_000 : 5_000;
          const prompt = `Watch this JEE lecture video and transcribe the spoken explanation and board equations into concise timestamped [HH:MM:SS] sections suitable for JEE Main & Advanced study notes. Translate Hindi explanations cleanly to English with LaTeX ($...$ / $$...$$). Start each segment on a new line as [HH:MM:SS] <topic & key notes>.`;
          let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
          const { result } = await Promise.race([
            generateWithModelFallback([models.fast], async (model) =>
              ai.models.generateContent({
                model,
                contents: [
                  {
                    role: 'user',
                    parts: [
                      { fileData: { fileUri: canonicalUrl, mimeType: 'video/*' } },
                      { text: prompt },
                    ],
                  },
                ],
              })
            ),
            new Promise<never>((_resolve, reject) => {
              timeoutHandle = setTimeout(
                () =>
                  reject(
                    new Error(
                      `YOUTUBE_GEMINI_TIMEOUT: Video transcription exceeded ${Math.round(
                        geminiTimeoutMs / 1000
                      )}s limit.`
                    )
                  ),
                geminiTimeoutMs
              );
            }),
          ]).finally(() => {
            if (timeoutHandle) clearTimeout(timeoutHandle);
          });

          const aiTranscript = String(result?.text || '').trim();
          if (aiTranscript.length > 0) {
            extractedVia = 'gemini_multimodal_video';
            const parsedFromAi = parseSrtVttOrTimestampTranscript(aiTranscript);
            if (parsedFromAi.length > 0) {
              parsedSegments = parsedFromAi;
            } else {
              parsedSegments = aiTranscript
                .split(/\n+/)
                .map((line, i) => {
                  const text = line.trim();
                  if (!text) return null;
                  const sec = i * 30;
                  const label = `${String(Math.floor(sec / 3600)).padStart(2, '0')}:${String(
                    Math.floor((sec % 3600) / 60)
                  ).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
                  return { timestampLabel: label, seconds: sec, text };
                })
                .filter((item): item is NonNullable<typeof item> => Boolean(item));
            }
          }
        } catch (aiErr: any) {
          logStructuredEvent('warn', 'youtube_gemini_multimodal_fallback_failed', {
            videoId,
            message: aiErr?.message || String(aiErr),
          });
        }
      }
    }
  }

  // Fail closed when no transcript could be extracted (never invent lecture content)
  if (parsedSegments.length === 0 && cleanTranscript.length < 40) {
    const supadataMissingHint =
      supadataError === 'SUPADATA_NOT_CONFIGURED'
        ? ' Configure SUPADATA_API_KEY on the backend for full AI audio transcription on videos without public captions.'
        : '';
    return {
      ok: false,
      statusCode: 422,
      errorBody: {
        status: 'CAPTIONS_UNAVAILABLE',
        errorCode: 'CAPTIONS_UNAVAILABLE',
        videoId,
        canonicalUrl,
        oembedVerified,
        metadata: {
          title: resolvedTitle || `YouTube Video (${videoId})`,
          authorName: authorName || null,
          thumbnailUrl,
          durationSeconds: durationSeconds || undefined,
          chaptersCount: chapters.length,
        },
        message: `Automated transcript extraction could not retrieve speech or captions for this video.${supadataMissingHint} You can optionally open "Advanced" to paste chapter timestamps or transcript text.`,
        requestId,
      },
    };
  }

  const formattedTranscript =
    parsedSegments.length > 0
      ? parsedSegments.map((s) => `[${s.timestampLabel}] ${s.text}`).join('\n')
      : cleanTranscript;

  const detected = detectJeeSubjectAndChapter(
    formattedTranscript.slice(0, 4000),
    resolvedTitle || `YouTube Lecture ${videoId}`
  );

  setJobStage(70, 'Indexing lecture segments & mapping JEE syllabus chapter...');

  const { record, deduplicated, job } = ingestMaterialSynchronously({
    uid,
    title: resolvedTitle || `${detected.chapter} (${videoId})`,
    subject: detected.subject,
    chapter: detected.chapter,
    sourceType: 'youtube',
    sourceRef: canonicalUrl,
    rawText: formattedTranscript,
    jobId: asyncMode ? undefined : jobId,
  });

  if (asyncMode && jobId) {
    updateIngestionJob(jobId, {
      status: 'running',
      progressPct: 76,
      stageMessage: 'Saving indexed lecture segments...',
      materialId: record.materialId,
      pageCount: record.pageCount,
      chunksIndexed: record.chunks.length,
      deduplicated,
    });
  }

  let persistenceDegraded = false;
  try {
    await persistIngestionRecordAndJob({ uid, record, job });
  } catch (err: any) {
    if (isFirestoreNotFoundOrUnavailableError(err)) {
      persistenceDegraded = true;
      logStructuredEvent('warn', 'ingest_youtube_persistence_degraded', {
        uid: uid.slice(0, 6),
        videoId,
        reason: err?.message || 'Firestore unavailable',
      });
    } else {
      return {
        ok: false,
        statusCode: err?.statusCode || 503,
        errorBody: {
          errorCode: err?.errorCode || 'PERSISTENCE_UNAVAILABLE',
          message: err?.message || 'Unable to persist YouTube study material.',
          requestId,
        },
      };
    }
  }

  setJobStage(85, 'Structuring Full Notes & 1-Page Quick Revision Sheet...');
  const synthesizedNotes = await synthesizeStructuredNotesWithGemini({
    title: record.title,
    subject: record.subject,
    chapter: record.chapter,
    sourceType: 'youtube',
    rawText: formattedTranscript,
    chapters: chapters.map((c) => ({ timestampLabel: c.timestampLabel, title: c.title })),
  });

  return {
    ok: true,
    statusCode: 200,
    payload: {
      status: 'VERIFIED_FROM_TRANSCRIPT',
      provenance: 'source_extracted',
      extractedVia,
      ...(persistenceDegraded ? { persistenceDegraded: true } : {}),
      videoId,
      canonicalUrl,
      oembedVerified,
      deduplicated,
      job,
      chapters,
      durationSeconds: durationSeconds || undefined,
      metadata: {
        title: record.title,
        authorName: authorName || null,
        thumbnailUrl,
        durationSeconds: durationSeconds || undefined,
      },
      segmentsCount: parsedSegments.length,
      segments: parsedSegments.slice(0, 120),
      transcriptText: formattedTranscript,
      synthesizedNotes: synthesizedNotes || undefined,
      material: {
        materialId: record.materialId,
        title: record.title,
        subject: record.subject,
        chapter: record.chapter,
        pageCount: record.pageCount,
        chunksIndexed: record.chunks.length,
        extractionQuality: record.extractionQuality,
        rawText: formattedTranscript,
      },
    },
  };
}

// Honest YouTube URL-only Supadata + YouTube Data API v3 + Innertube + Async Job pipeline
ingestionRouter.post('/youtube', async (req: AuthenticatedRequest, res: Response) => {
  const uid = req.userUid!;
  const { url = '', transcriptText = '', title: customTitle, async: useAsync = false } = req.body || {};

  const videoId = extractYouTubeVideoId(String(url));
  if (!videoId) {
    res.status(400).json({
      errorCode: 'INVALID_YOUTUBE_URL',
      message:
        'Please enter a valid YouTube lecture URL (youtube.com/watch?v=..., youtu.be/..., /shorts/..., or /live/...).',
      requestId: req.requestId,
    });
    return;
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const cleanTranscript = String(transcriptText || '').trim();

  const jobCreated = createIngestionJob({
    uid,
    jobType: 'youtube_ingest',
    sourceLabel: (typeof customTitle === 'string' && customTitle.trim()) || canonicalUrl,
  });

  if (!jobCreated.allowed && useAsync) {
    res.status(429).json({
      errorCode: 'TOO_MANY_ACTIVE_JOBS',
      message: jobCreated.reason || 'Too many concurrent YouTube jobs running.',
      requestId: req.requestId,
    });
    return;
  }

  const jobId = jobCreated.job?.jobId;

  if (useAsync && jobId) {
    updateIngestionJob(jobId, {
      status: 'running',
      progressPct: 10,
      stageMessage: 'Starting YouTube lecture extraction...',
    });
    res.status(202).json({
      status: 'QUEUED',
      jobId,
      job: jobCreated.job,
      videoId,
      canonicalUrl,
    });

    void runYouTubeExtractionPipeline({
      uid,
      videoId,
      canonicalUrl,
      customTitle: typeof customTitle === 'string' ? customTitle : undefined,
      cleanTranscript,
      jobId,
      asyncMode: true,
      requestId: req.requestId,
    })
      .then((outcome) => {
        if (outcome.ok) {
          updateIngestionJob(jobId, {
            status: 'completed',
            progressPct: 100,
            stageMessage: 'Structured Full Notes & Quick Sheet ready!',
            result: outcome.payload,
          });
        } else {
          updateIngestionJob(jobId, {
            status: 'failed',
            progressPct: 100,
            errorCode: String(outcome.errorBody.errorCode || 'YOUTUBE_EXTRACTION_FAILED'),
            errorMessage: String(
              outcome.errorBody.message || 'Automated YouTube transcript extraction failed.'
            ),
            result: outcome.errorBody,
          });
        }
      })
      .catch((err: any) => {
        updateIngestionJob(jobId, {
          status: 'failed',
          progressPct: 100,
          errorCode: err?.errorCode || 'YOUTUBE_EXTRACTION_FAILED',
          errorMessage: err?.message || 'Unexpected error during YouTube extraction.',
        });
      });
    return;
  }

  const outcome = await runYouTubeExtractionPipeline({
    uid,
    videoId,
    canonicalUrl,
    customTitle: typeof customTitle === 'string' ? customTitle : undefined,
    cleanTranscript,
    jobId,
    asyncMode: false,
    requestId: req.requestId,
  });

  if (!outcome.ok) {
    if (jobId) {
      updateIngestionJob(jobId, {
        status: 'failed',
        progressPct: 100,
        errorCode: String(outcome.errorBody.errorCode || 'YOUTUBE_EXTRACTION_FAILED'),
        errorMessage: String(outcome.errorBody.message || 'YouTube extraction failed.'),
      });
    }
    res.status(outcome.statusCode).json(outcome.errorBody);
    return;
  }

  if (jobId) {
    updateIngestionJob(jobId, {
      status: 'completed',
      progressPct: 100,
      stageMessage: 'Completed',
    });
  }
  res.json(outcome.payload);
});
