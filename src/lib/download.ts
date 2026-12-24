/** Saves text as a file from the browser. */
export function downloadFile(
  filename: string,
  contents: string,
  mimeType: string
): void {
  const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Safari cancels the download if the URL goes away at once.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
