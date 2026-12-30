import { ui } from './ui.ts';
export async function shareLink(touch: boolean, url: string, text: string, ok: string) {
  if (touch && navigator.share) {
    try {
      await navigator.share({ title: 'Down Round', text, url });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  await copy(`${url}`, ok);
}
async function copy(text: string, ok: string) {
  try {
    await navigator.clipboard.writeText(text);
    ui.toast(ok);
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    document.body.append(textarea);
    textarea.select();
    const done = document.execCommand('copy');
    textarea.remove();
    ui.toast(done ? ok : text, done ? 2600 : 9000);
  }
}
export async function shareVideo(touch: boolean, file: File, text: string) {
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 20_000);
  await copy(text, 'Clip saved, caption and link copied. Paste them into your post.');
}
