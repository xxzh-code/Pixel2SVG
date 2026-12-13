/**
 * 预览请求的 latest-wins 序列。
 *
 * 每次发起预览生成时取一个新 token；响应回来时只有 token 仍等于当前值才允许
 * 更新 UI，从而丢弃设置快速变化或取消后产生的过期位图。
 */
export class PreviewRequestGate {
  private current = 0;

  /** 开始一个新请求，返回它的 token。 */
  next(): number {
    this.current += 1;
    return this.current;
  }

  /** 当前 token 是否仍是最新请求。 */
  isCurrent(token: number): boolean {
    return token === this.current;
  }

  /** 使所有已发出的请求失效（不产生新请求）。 */
  invalidate(): void {
    this.current += 1;
  }

  /**
   * 判断响应是否仍可提交；过期响应没有所有者，必须显式关闭其位图。
   */
  accept<T extends { bitmap: ImageBitmap | null }>(
    token: number,
    outcome: T,
  ): boolean {
    if (this.isCurrent(token)) {
      return true;
    }
    outcome.bitmap?.close();
    return false;
  }
}
