/**
 * Minimal typings for gifenc 1.0.3 (the package ships none). Only what core/export uses.
 * See node_modules/gifenc/README.md.
 */
declare module 'gifenc' {
  /** RGB (or RGBA for 'rgba4444') palette entries in 0..255. */
  export type GifPalette = number[][];
  export type GifColorFormat = 'rgb565' | 'rgb444' | 'rgba4444';

  export interface QuantizeOptions {
    format?: GifColorFormat;
    oneBitAlpha?: boolean | number;
    clearAlpha?: boolean;
    clearAlphaThreshold?: number;
    clearAlphaColor?: number;
  }

  export interface WriteFrameOptions {
    /** Required for the first frame (becomes the global color table); later frames → local table. */
    palette?: GifPalette | null;
    first?: boolean;
    transparent?: boolean;
    transparentIndex?: number;
    /** Milliseconds (encoded as round(delay / 10) centiseconds). */
    delay?: number;
    /** -1 once, 0 forever, n times. */
    repeat?: number;
    colorDepth?: number;
    /** GIF disposal method override (-1 = encoder default). */
    dispose?: number;
  }

  export interface GifEncoderStream {
    writeByte(b: number): void;
    writeBytes(data: ArrayLike<number>, offset?: number, byteLength?: number): void;
  }

  export interface GifEncoderInstance {
    reset(): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
    readonly buffer: ArrayBuffer;
    readonly stream: GifEncoderStream;
    writeHeader(): void;
    writeFrame(index: Uint8Array, width: number, height: number, opts?: WriteFrameOptions): void;
  }

  export function GIFEncoder(opts?: { auto?: boolean; initialCapacity?: number }): GifEncoderInstance;
  export function quantize(rgba: Uint8Array | Uint8ClampedArray, maxColors: number, opts?: QuantizeOptions): GifPalette;
  export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, palette: GifPalette, format?: GifColorFormat): Uint8Array;
  export function nearestColorIndex(palette: GifPalette, pixel: number[]): number;
  export function nearestColorIndexWithDistance(palette: GifPalette, pixel: number[]): [number, number];
  export function prequantize(rgba: Uint8Array | Uint8ClampedArray, opts?: { roundRGB?: number; roundAlpha?: number; oneBitAlpha?: boolean | number }): void;
  export default GIFEncoder;
}
