/** 预览生成阶段；idle 表示当前 key 的预览与统计都已就绪。 */
export type PreviewStatus = "idle" | "settling" | "updating" | "error";

/**
 * 预览状态文案。
 *
 * - settling：输入已变化，等待 300ms settle；
 * - updating：请求已交给 Worker（可能单飞排队）；
 * - error：Worker/光栅化失败，界面必须明确报错。
 */
export function previewStatusLabel(
  status: PreviewStatus,
  error: string | null,
): string | null {
  switch (status) {
    case "settling":
      return "预览待更新…";
    case "updating":
      return "正在更新预览…";
    case "error":
      return `输出预览失败：${error ?? "未知错误"}`;
    default:
      return null;
  }
}
