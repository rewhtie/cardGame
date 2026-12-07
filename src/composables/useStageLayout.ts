import { readonly, ref } from 'vue'

/**
 * 舞台的「紧凑视口」：手机横屏时不再把 1280×720 整块塞进屏幕，
 * 而是按宽度铺满、设计高度动态（600–720），字号能大 15% 左右。
 * 计算和写入只由 StageFrame 负责，各个界面只读，用来做紧凑间距。
 */
const compact = ref(false)
const designHeight = ref(720)

export function setStageLayout(next: { compact: boolean; designHeight: number }) {
  if (compact.value !== next.compact) compact.value = next.compact
  if (designHeight.value !== next.designHeight) designHeight.value = next.designHeight
}

export function useStageLayout() {
  return { compact: readonly(compact), designHeight: readonly(designHeight) }
}
