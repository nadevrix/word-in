// How big and fast the signing is, from 0 to 1. Only a tiny grey copy of the picture is compared, on this computer.
export class Energy {
  constructor(source) { this.source = source; this.c = new OffscreenCanvas(48, 36); this.pen = this.c.getContext('2d', { willReadFrequently: true }); this.level = 0; this.peak = 0 }
  look() {
    this.pen.drawImage(this.source, 0, 0, 48, 36); const d = this.pen.getImageData(0, 0, 48, 36).data, now = new Uint8Array(1728); let sum = 0
    for (let i = 0; i < 1728; i++) { now[i] = d[i * 4 + 1]; if (this.old) { const x = Math.abs(now[i] - this.old[i]); if (x > 10) sum += x } }
    this.old = now; this.level += (Math.min(1, sum / 1728 / 7) - this.level) * .35; this.peak = Math.max(this.level, this.peak * .985); return this.peak
  }
}
