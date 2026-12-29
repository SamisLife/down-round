// Films the finish replay into a short video with the time burned in, ready to post.
import { HILL } from './place.ts';
export class ClipRecorder {
  private c = document.createElement('canvas');
  private g = this.c.getContext('2d', { alpha: false })!;
  private rec: MediaRecorder | null = null;
  private parts: Blob[] = [];
  private stream: MediaStream | null = null;
  active = false;
  file: File | null = null;
  static type(): string | null {
    if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return null;
    return (
      ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) =>
        MediaRecorder.isTypeSupported(t),
      ) ?? null
    );
  }
  start(audio: MediaStream | null, portrait: boolean): boolean {
    const type = ClipRecorder.type();
    if (!type) return false;
    this.cancel();
    [this.c.width, this.c.height] = portrait ? [720, 1280] : [1280, 720];
    this.g.fillRect(0, 0, 1, 1);
    this.stream = this.c.captureStream(30);
    for (const t of audio?.getAudioTracks() ?? []) this.stream.addTrack(t);
    try {
      this.rec = new MediaRecorder(this.stream, { mimeType: type, videoBitsPerSecond: 5_000_000 });
    } catch {
      return false;
    }
    const parts: Blob[] = (this.parts = []);
    this.rec.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data);
    };
    this.rec.start(500);
    this.active = true;
    this.file = null;
    return true;
  }
  /** Call right after rendering, in the same frame. */
  frame(src: HTMLCanvasElement, o: { time: string; line: string; place: string }) {
    if (!this.active) return;
    const { width: w, height: h } = this.c,
      g = this.g,
      k = Math.max(w / src.width, h / src.height),
      dw = src.width * k,
      dh = src.height * k;
    g.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
    const u = Math.min(w, h) / 720,
      f = (px: number, wt = 900) => {
        g.font = `${wt} ${px * u}px Overpass, "Arial Narrow", sans-serif`;
      },
      x = 36 * u;
    g.textBaseline = 'alphabetic';
    f(104);
    const tw = g.measureText(o.time).width;
    const y = h - (w < h ? 250 : 56) * u;
    g.fillStyle = '#fafaf6';
    g.beginPath();
    g.roundRect(x, y - 98 * u, tw + 44 * u, 122 * u, 12 * u);
    g.fill();
    g.strokeStyle = '#16181a';
    g.lineWidth = 4 * u;
    g.beginPath();
    g.roundRect(x + 5 * u, y - 93 * u, tw + 34 * u, 112 * u, 9 * u);
    g.stroke();
    g.fillStyle = '#16181a';
    g.fillText(o.time, x + 22 * u, y);
    f(34);
    const lw = g.measureText(o.line).width;
    g.fillStyle = '#c8402a';
    g.beginPath();
    g.roundRect(x, y - 162 * u, lw + 32 * u, 54 * u, 8 * u);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(o.line, x + 16 * u, y - 123 * u);
    f(28);
    g.fillStyle = '#fff';
    g.shadowColor = 'rgba(0,0,0,.7)';
    g.shadowBlur = 8 * u;
    g.textAlign = 'right';
    g.fillText(o.place, w - 36 * u, 60 * u);
    g.textAlign = 'left';
    g.shadowBlur = 0;
  }
  stop(): Promise<File | null> {
    const r = this.rec;
    if (!r || !this.active) return Promise.resolve(this.file);
    this.active = false;
    const parts = this.parts;
    return new Promise((ok) => {
      r.onstop = () => {
        const t = r.mimeType.split(';')[0] || 'video/webm',
          b = new Blob(parts, { type: t });
        if (this.rec === r) {
          this.file =
            b.size > 2000
              ? new File([b], `down-round-${HILL}.${t.includes('mp4') ? 'mp4' : 'webm'}`, { type: t })
              : null;
          this.rec = null;
        }
        ok(this.file);
      };
      r.stop();
      for (const t of this.stream?.getVideoTracks() ?? []) t.stop();
    });
  }
  cancel() {
    this.active = false;
    if (this.rec && this.rec.state !== 'inactive') {
      this.rec.onstop = null;
      this.rec.stop();
    }
    this.rec = null;
    this.file = null;
  }
}
