/** A safe file name from a scenario name, e.g. "Goblin cave" → "Goblin-cave". */
export function safeName(name: string, fallback = 'scenario'): string {
  return name.trim().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
}

/** Offer `text` as a file download. (Blocked inside the artifact viewer; callers also offer Copy JSON.) */
export function downloadText(fileName: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
