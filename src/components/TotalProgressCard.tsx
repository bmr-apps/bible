import type { ReactNode } from "react";
import type { Progress } from "../api/types";
import { formatCount, formatKoDate, formatPercent } from "../lib/format";
import { bi } from "../lib/i18n";

/**
 * 전체 1독 달성률 통합 카드 — 읽기표와 홈이 같은 컴포넌트·같은 스타일을 함께 쓴다.
 *
 * 맨 위에 전체 퍼센트와 장 수, 진행 막대를 크게 두고, 두 번째 줄에 구약·신약의
 * 큰 퍼센트와 미니 막대를 나란히 둔다. 맨 아래에 최근 완료일을 적는다.
 *
 * 66권 완독 칩 영역은 읽기표에만 있으므로 children 으로 받는다 —
 * 홈은 children 을 넘기지 않아 칩 없이 같은 카드만 보인다.
 */
export function TotalProgressCard({
  progress,
  ariaLabel,
  children,
  action,
}: {
  progress: Progress;
  /** 화면별로 다른 안내 이름이 필요할 때만 넘긴다. */
  ariaLabel?: string;
  /** 읽기표의 66권 완독 현황 — 홈에서는 넘기지 않는다. */
  children?: ReactNode;
  /** 카드 오른쪽 위에 놓을 작은 조작(읽기표의 '66권 완독 표시' 스위치). */
  action?: ReactNode;
}) {
  return (
    <section
      className="total-progress"
      aria-label={ariaLabel ?? bi("전체 성경 1독 달성률", "Whole Bible reading progress")}
    >
      <div className="tp-head">
        <div className="tp-head-text">
          <span className="total-progress-label">{bi("전체 1독 달성률", "Whole Bible")}</span>
          <div className="tp-main">
            <em className="tp-percent">{formatPercent(progress.total.percent)}</em>
            <p className="tp-count">
              <b>{formatCount(progress.total.completed)}</b>
              <span>
                {` / ${formatCount(progress.total.total)}`}
                {bi("장", " chapters")}
              </span>
            </p>
          </div>
        </div>
        {action && <div className="tp-head-action">{action}</div>}
      </div>
      <div
        className="total-progress-track"
        role="progressbar"
        aria-label={bi("전체 1독 달성률 진행 막대", "Whole Bible progress bar")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.total.percent}
      >
        <i style={{ width: `${Math.min(100, progress.total.percent)}%` }} />
      </div>

      <div className="tp-split">
        <div className="tp-part old">
          <div className="tp-part-head">
            <span className="tp-part-name">{bi("구약", "Old Testament")}</span>
            <em className="tp-part-percent">{formatPercent(progress.old.percent)}</em>
          </div>
          <div className="mini-track" aria-hidden="true">
            <i style={{ width: `${Math.min(100, progress.old.percent)}%` }} />
          </div>
          <p className="tp-part-count">
            <b>{formatCount(progress.old.completed)}</b>
            <span>
              {`/${formatCount(progress.old.total)}`}
              {bi("장", " ch")}
            </span>
          </p>
        </div>
        <div className="tp-part new">
          <div className="tp-part-head">
            <span className="tp-part-name">{bi("신약", "New Testament")}</span>
            <em className="tp-part-percent">{formatPercent(progress.new.percent)}</em>
          </div>
          <div className="mini-track" aria-hidden="true">
            <i style={{ width: `${Math.min(100, progress.new.percent)}%` }} />
          </div>
          <p className="tp-part-count">
            <b>{formatCount(progress.new.completed)}</b>
            <span>
              {`/${formatCount(progress.new.total)}`}
              {bi("장", " ch")}
            </span>
          </p>
        </div>
      </div>

      <p className="tp-foot">
        {bi("최근 완료일 ", "Last read on ")}
        {formatKoDate(progress.last_completed_at)}
      </p>

      {children}
    </section>
  );
}
