import type { ReactNode } from "react";

export interface CardProps {
  index: string;
  title: string;
  badge?: string;
  accent?: boolean;
  children: ReactNode;
}

/** v1.5 视觉语言的卡片：纸张底、硬边框、编号 + 标题 + 角标。 */
export function Card({ index, title, badge, accent = false, children }: CardProps) {
  return (
    <section className={accent ? "card card--accent" : "card"}>
      <header className="card__head">
        <span className="card__index">{index}</span>
        <h2 className="card__title">{title}</h2>
        {badge ? <span className="card__badge">{badge}</span> : null}
      </header>
      <div className="card__body">{children}</div>
    </section>
  );
}
