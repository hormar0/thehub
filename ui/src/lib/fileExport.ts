import { api } from './api';

export const EXPORT_SAVED_EVENT = 'hub:export-saved';

type ExportSaveResult = { ok: boolean; path: string; filename: string };

function notifySaved(filename: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<string>(EXPORT_SAVED_EVENT, { detail: filename }));
  }
}

async function saveBlob(blob: Blob, filename: string) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  const result = await api<ExportSaveResult>('/exports/save-file', 'POST', { filename, content_base64: btoa(binary) });
  notifySaved(result.filename);
}

async function saveText(text: string, filename: string) {
  const result = await api<ExportSaveResult>('/exports/save-file', 'POST', { filename, text });
  notifySaved(result.filename);
}

function browserDownload(blob: Blob, filename: string) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function downloadBlobToHub(blob: Blob, filename: string) {
  browserDownload(blob, filename);
  await saveBlob(blob, filename);
}

export async function downloadTextToHub(filename: string, text: string, type = 'text/plain;charset=utf-8') {
  browserDownload(new Blob([text], { type }), filename);
  await saveText(text, filename);
}
