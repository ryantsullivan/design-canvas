// Puts pictures together as an MP4, with what the browser has to encode them.
import {
  BufferTarget,
  getFirstEncodableVideoCodec,
  Mp4OutputFormat,
  Output,
  Quality,
  VideoSample,
  VideoSampleSource,
  type VideoCodec,
} from 'mediabunny';

/** The first plays everywhere. The others are for a browser that cannot make it. */
const CODECS: VideoCodec[] = ['avc', 'vp9', 'av1'];
const quality = new Quality('very-high');

export class Film {
  private readonly target = new BufferTarget();
  private readonly output: Output;
  private readonly source: VideoSampleSource;

  private constructor(
    private readonly codec: VideoCodec,
    private readonly fps: number,
  ) {
    this.output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: this.target,
    });
    this.source = new VideoSampleSource({ codec, quality });
    this.output.addVideoTrack(this.source, { frameRate: fps });
  }

  static async of(width: number, height: number, fps: number): Promise<Film> {
    const codec =
      typeof VideoEncoder === 'function'
        ? await getFirstEncodableVideoCodec(CODECS, { width, height, quality })
        : null;
    if (!codec)
      throw new Error(
        'This browser cannot make a video of this size. Try a smaller artboard, or open the canvas in a current Chrome or Edge.',
      );
    const film = new Film(codec, fps);
    await film.output.start();
    return film;
  }

  async add(image: ImageBitmap, n: number) {
    const sample = new VideoSample(image, { timestamp: n / this.fps, duration: 1 / this.fps });
    try {
      await this.source.add(sample);
    } finally {
      sample.close();
    }
  }

  async end(): Promise<Blob> {
    await this.output.finalize();
    return new Blob([this.target.buffer!], { type: 'video/mp4' });
  }

  drop = () => this.output.cancel();

  /** What the person should know before they send it. */
  get remarks(): string[] {
    return this.codec === 'avc'
      ? []
      : [
          `This browser cannot encode H.264, so the video is in ${this.codec === 'vp9' ? 'VP9' : 'AV1'}. Some players do not show that.`,
        ];
  }
}
