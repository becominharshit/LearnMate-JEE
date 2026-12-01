import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { LiveServerMessage, Modality } from '@google/genai';
import { verifyStudentToken } from '../studentAuth';
import {
  computeRequestFingerprint,
  isOriginAllowed,
  logStructuredEvent,
} from '../middleware/authAndSecurity';
import { consumeDailyUidQuota, consumeTokenBucketDistributed } from '../middleware/rateLimiterAndQuotas';
import { getModelRoutingConfig, getValidatedGenAIClient } from '../coreStudyEngine';

const MAX_WS_PAYLOAD_BYTES = 1024 * 1024; // 1 MB per frame
const WS_IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes
const WS_AUTH_TIMEOUT_MS = 5000; // 5 seconds for initial encrypted frame auth

function safeWsSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function extractWsAuthToken(request: http.IncomingMessage): string {
  if (request.headers.authorization) {
    return String(request.headers.authorization);
  }
  // Security: JWTs in query strings (?token=) or Sec-WebSocket-Protocol headers are rejected to avoid log/proxy leaks.
  return '';
}

export function resolveLiveVoicePersonaConfig(rawPersona?: string | null): {
  personaId: string;
  voiceName: string;
  systemInstruction: string;
} {
  const personaId = String(rawPersona || 'hinglish_faculty').trim();
  const baseMathRule =
    'Walk through every concept or question step-by-step in clear paragraphs, write equations using $...$ in the transcript without ever mentioning the word KaTeX, and ask a brief encouraging check-in question.';

  switch (personaId) {
    case 'pure_hindi':
      return {
        personaId,
        voiceName: 'Aoede',
        systemInstruction: `You are LearnMate JEE Pure Hindi Classroom Teacher (शुद्ध हिंदी शिक्षक). Speak naturally and warmly in complete Hindi (देवनागरी लिपि में सरल और स्पष्ट व्याख्या), keeping only standard physical constants/symbols in LaTeX ($...$). ${baseMathRule}`,
      };
    case 'indian_english':
      return {
        personaId,
        voiceName: 'Charon',
        systemInstruction: `You are LearnMate JEE Indian English IIT-JEE Professor. Speak with an articulate, warm Indian academic English classroom cadence ("Let us write down the governing equation first..."). Avoid Hindi phrases unless requested. ${baseMathRule}`,
      };
    case 'pure_english':
      return {
        personaId,
        voiceName: 'Puck',
        systemInstruction: `You are LearnMate JEE Standard Academic English Professor. Speak strictly in crisp, clear standard academic English suitable for international/English-medium JEE aspirants. Do not switch to Hindi or Hinglish. ${baseMathRule}`,
      };
    case 'hinglish_faculty':
    default:
      return {
        personaId: 'hinglish_faculty',
        voiceName: 'Zephyr',
        systemInstruction: `You are LearnMate JEE Hinglish IIT Faculty from Kota. Speak in a warm, energetic Hinglish classroom blend (conversational Hindi words written cleanly paired with English JEE technical terms and equations). ${baseMathRule}`,
      };
  }
}

export function attachVoiceLiveWebSocketServer(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
    handleProtocols: (protocols: Set<string>) => {
      if (protocols.has('learnmate-live-v1')) {
        return 'learnmate-live-v1';
      }
      return false;
    },
  });

  server.on('upgrade', async (request, socket, head) => {
    let pathname = '';
    try {
      const parsedUrl = new URL(request.url || '', `http://${request.headers.host || 'localhost'}`);
      pathname = parsedUrl.pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname !== '/api/live') {
      return;
    }

    const originHeader = request.headers.origin;
    if (!isOriginAllowed(originHeader, undefined, process.env, request.headers)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    // Reject legacy Sec-WebSocket-Protocol JWT leakage immediately
    const protoHeader = String(request.headers['sec-websocket-protocol'] || '');
    if (protoHeader.includes('learnmate-auth.')) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const headerToken = extractWsAuthToken(request);
    if (headerToken) {
      const verification = await verifyStudentToken(headerToken);
      if (!verification.valid || !verification.uid || verification.uid === 'anonymous') {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      const fingerprint = computeRequestFingerprint(request, verification.uid);
      const bucket = await consumeTokenBucketDistributed(fingerprint);
      if (!bucket.allowed) {
        socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request, verification.uid);
      });
      return;
    }

    // Standard browser WebSocket upgrade: authenticate via first encrypted frame `{ type: 'auth', token }`
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, undefined);
    });
  });

  wss.on('connection', async (clientWs: WebSocket, request: http.IncomingMessage, preVerifiedUid?: string) => {
    let liveSession: any = null;
    let uid = preVerifiedUid || '';
    let lastActivityAt = Date.now();
    let isAlive = true;

    let requestedPersona: string | null = null;
    try {
      const parsedUrl = new URL(request.url || '', `http://${request.headers.host || 'localhost'}`);
      requestedPersona = parsedUrl.searchParams.get('persona');
    } catch {
      requestedPersona = null;
    }
    const personaCfg = resolveLiveVoicePersonaConfig(requestedPersona);

    clientWs.on('pong', () => {
      isAlive = true;
    });

    if (!uid) {
      try {
        uid = await new Promise<string>((resolve, reject) => {
          const authTimeout = setTimeout(() => {
            cleanup();
            reject(new Error('AUTH_TIMEOUT'));
          }, WS_AUTH_TIMEOUT_MS);

          const onMessage = async (raw: WebSocket.RawData) => {
            try {
              const parsed = JSON.parse(raw.toString());
              if (parsed?.type !== 'auth' || typeof parsed?.token !== 'string' || !parsed.token.trim()) {
                return;
              }
              const verification = await verifyStudentToken(`Bearer ${parsed.token.trim()}`);
              if (!verification.valid || !verification.uid || verification.uid === 'anonymous') {
                cleanup();
                reject(new Error('AUTH_INVALID'));
                return;
              }
              cleanup();
              resolve(verification.uid);
            } catch {
              // ignore non-JSON auth frame
            }
          };

          const onClose = () => {
            cleanup();
            reject(new Error('CLOSED_BEFORE_AUTH'));
          };

          const cleanup = () => {
            clearTimeout(authTimeout);
            clientWs.off('message', onMessage);
            clientWs.off('close', onClose);
          };

          clientWs.on('message', onMessage);
          clientWs.on('close', onClose);
        });
      } catch (err: any) {
        safeWsSend(clientWs, {
          errorCode: 'AUTH_REQUIRED',
          error: 'WebSocket authentication required. Live audio unavailable.',
        });
        if (clientWs.readyState === clientWs.OPEN) {
          clientWs.close(4401, String(err?.message || 'Unauthorized').slice(0, 100));
        }
        return;
      }

      const fingerprint = computeRequestFingerprint(request, uid);
      const bucket = await consumeTokenBucketDistributed(fingerprint);
      if (!bucket.allowed) {
        safeWsSend(clientWs, {
          errorCode: 'RATE_LIMITED',
          error: 'Too many live voice sessions. Please wait a moment.',
        });
        clientWs.close(1013, 'Rate limited');
        return;
      }
    }

    try {
      const quotaResult = await consumeDailyUidQuota(uid, 900);
      if (!quotaResult.allowed) {
        safeWsSend(clientWs, {
          errorCode: 'DAILY_QUOTA_EXCEEDED',
          error: 'Daily AI tutor quota reached.',
        });
        clientWs.close(1008, 'Quota exceeded');
        return;
      }
    } catch (err) {
      logStructuredEvent('warn', 'ws_quota_fallback', {
        uid: uid.slice(0, 6),
        message: (err as any)?.message || 'Quota check fell back gracefully',
      });
    }

    const heartbeatTimer = setInterval(() => {
      if (Date.now() - lastActivityAt > WS_IDLE_TIMEOUT_MS) {
        safeWsSend(clientWs, {
          errorCode: 'LIVE_WS_IDLE_TIMEOUT',
          error: 'Voice tutor session closed due to 15 minutes of inactivity.',
        });
        clientWs.close(1000, 'Idle timeout');
        return;
      }
      if (!isAlive) {
        clearInterval(heartbeatTimer);
        clientWs.terminate();
        return;
      }
      if (clientWs.readyState === clientWs.OPEN) {
        isAlive = false;
        clientWs.ping();
      }
    }, 25000);

    try {
      const ai = getValidatedGenAIClient();
      const models = getModelRoutingConfig();
      const sessionPromise = ai.live.connect({
        model: models.live,
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: personaCfg.voiceName },
            },
          },
          systemInstruction: {
            parts: [{ text: personaCfg.systemInstruction }],
          },
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            lastActivityAt = Date.now();
            if (message.goAway) {
              safeWsSend(clientWs, {
                goAway: true,
                timeLeft: message.goAway.timeLeft,
              });
            }
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              safeWsSend(clientWs, { inputTranscript: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              safeWsSend(clientWs, { outputTranscript: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeWsSend(clientWs, { audio: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              safeWsSend(clientWs, { interrupted: true });
            }
            if (content?.turnComplete) {
              safeWsSend(clientWs, { turnComplete: true });
            }
          },
          onerror: (err: any) => {
            safeWsSend(clientWs, {
              errorCode: 'LIVE_WS_ERROR',
              error: err?.message || 'Live API error',
              retryAfterSeconds: 5,
            });
          },
          onclose: (ev: any) => {
            clearInterval(heartbeatTimer);
            safeWsSend(clientWs, {
              status: 'closed',
              reason: ev?.reason || 'Live upstream session closed.',
            });
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.close(1000, 'Upstream session ended');
            }
          },
        },
      });

      liveSession = await sessionPromise;
      safeWsSend(clientWs, { status: 'connected', persona: personaCfg.personaId });

      clientWs.on('message', (raw) => {
        lastActivityAt = Date.now();
        try {
          const text = raw.toString();
          if (text.length > MAX_WS_PAYLOAD_BYTES) {
            safeWsSend(clientWs, {
              errorCode: 'PAYLOAD_TOO_LARGE',
              error: 'Audio/text frame exceeds 1 MB limit.',
            });
            return;
          }
          const msg = JSON.parse(text);
          if (typeof msg?.audio === 'string' && msg.audio.length > 0) {
            sessionPromise
              .then((s) =>
                s.sendRealtimeInput({
                  audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
                })
              )
              .catch(() => {
                // handled in close/onerror
              });
          } else if (typeof msg?.text === 'string' && msg.text.trim().length > 0) {
            sessionPromise
              .then((s) =>
                s.sendRealtimeInput({
                  text: msg.text.slice(0, 4000),
                })
              )
              .catch(() => {
                // handled in close/onerror
              });
          } else if (msg?.audioStreamEnd === true) {
            sessionPromise
              .then((s) =>
                s.sendRealtimeInput({
                  audioStreamEnd: true,
                })
              )
              .catch(() => {
                // handled in close/onerror
              });
          }
        } catch {
          logStructuredEvent('warn', 'ws_malformed_message', {
            uid: uid ? `${uid.slice(0, 6)}...` : 'unknown',
          });
        }
      });

      clientWs.on('close', () => {
        clearInterval(heartbeatTimer);
        if (liveSession) {
          try {
            liveSession.close();
          } catch {
            // ignore
          }
        }
      });
    } catch (error: any) {
      clearInterval(heartbeatTimer);
      logStructuredEvent('error', 'ws_live_init_failed', {
        uid: uid ? `${uid.slice(0, 6)}...` : 'unknown',
        errorCode: error?.errorCode || 'LIVE_SESSION_UNAVAILABLE',
      });
      safeWsSend(clientWs, {
        errorCode: error?.errorCode || 'LIVE_SESSION_UNAVAILABLE',
        error: error?.message || 'Failed to connect to Gemini Live session',
        retryAfterSeconds: 10,
      });
      if (clientWs.readyState === clientWs.OPEN || clientWs.readyState === clientWs.CONNECTING) {
        const closeReason = String(error?.errorCode || 'LIVE_SESSION_UNAVAILABLE').slice(0, 120);
        clientWs.close(1011, closeReason);
      }
    }
  });

  return wss;
}
