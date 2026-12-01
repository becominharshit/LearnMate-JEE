import { apiFetch } from '../config/apiConfig';
import { CBTQuestion } from '../utils/jeeEngine';

const packCache = new Map<string, Promise<CBTQuestion[]>>();

export async function fetchStrippedPyqPack(
  packId:
    | 'jee-main-mock-75'
    | 'jee-advanced-mock'
    | 'neet-ug-papers'
    | 'bitsat-papers'
    | 'jee-main-shifts'
    | 'jee-advanced-papers'
): Promise<CBTQuestion[]> {
  const existing = packCache.get(packId);
  if (existing) return existing;

  const promise = apiFetch(`/api/pyq/packs/${packId}`)
    .then(async (resp) => {
      if (!resp.ok) {
        packCache.delete(packId);
        return [];
      }
      const data = (await resp.json()) as { questions?: CBTQuestion[] };
      if (Array.isArray(data?.questions) && data.questions.length > 0) {
        return data.questions;
      }
      packCache.delete(packId);
      return [];
    })
    .catch(() => {
      packCache.delete(packId);
      return [];
    });

  packCache.set(packId, promise);
  return promise;
}

export async function fetchAllStrippedPyqQuestions(): Promise<CBTQuestion[]> {
  try {
    const resp = await apiFetch('/api/pyq/questions?page=1&limit=100');
    if (!resp.ok) return [];
    const data = (await resp.json()) as { items?: CBTQuestion[]; totalCount?: number };
    if (!Array.isArray(data?.items)) return [];

    const allItems = [...data.items];
    const totalCount = Number(data.totalCount || allItems.length);
    if (totalCount > 100) {
      const resp2 = await apiFetch('/api/pyq/questions?page=2&limit=100');
      if (resp2.ok) {
        const data2 = (await resp2.json()) as { items?: CBTQuestion[] };
        if (Array.isArray(data2?.items)) {
          allItems.push(...data2.items);
        }
      }
    }
    return allItems;
  } catch {
    return [];
  }
}
