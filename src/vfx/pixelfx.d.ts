// 只声明适配层用到的上游接口，原始 JS 保持不变。
declare module '*pixelfx/core/fx.js' {
  interface Frame {
    w: number
    h: number
    color: Uint32Array
    light: Uint32Array
  }
  export function createFrame(w: number, h: number): Frame
  export function clearFrame(frame: Frame): void
  export function composite(frame: Frame, out: Uint8ClampedArray): void
  export function createFx(
    module: object,
    options: Record<string, unknown>,
  ): {
    t: number
    options: Record<string, unknown>
    update(seconds: number): void
    draw(frame: Frame, layer: 'front' | 'back'): void
    done(): boolean
  }
}
