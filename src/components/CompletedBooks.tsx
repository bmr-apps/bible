import type { Book } from "../api/types";
import { formatCount } from "../lib/format";
import { bi } from "../lib/i18n";

/**
 * 66권 완독 현황 — `N / 66권 완독` 줄과 정경 순서의 66권 칩.
 *
 * 내 읽기표(ChecklistPage)와 다른 사람 읽기표(PersonPage)가 같은 모양을 쓰도록 한곳에 둔다.
 * 칩을 누르면 그 권의 읽기표 줄로 내려간다(onPick).
 * 두 화면 모두 이 사람이 '66권 완독 표시'를 켜 두었을 때만 이 컴포넌트를 그린다.
 */
export function CompletedBooks({
  books,
  onPick,
}: {
  books: Book[];
  /** 칩을 눌렀을 때 그 권으로 내려가기 — 권을 펼쳐 두는 일은 부르는 화면이 한다. */
  onPick: (book: Book) => void;
}) {
  const ordered = [...books].sort((a, b) => a.canonical_order - b.canonical_order);
  const completed = ordered.filter(
    (book) => book.chapter_count > 0 && book.completed_count >= book.chapter_count,
  ).length;

  return (
    <div className="tp-books">
      <p className="tp-books-title">
        <b>{formatCount(completed)}</b>
        <span>
          {` / ${formatCount(ordered.length)}`}
          {bi("권 완독", " books completed")}
        </span>
      </p>
      <ul className="tp-book-chips" aria-label={bi("성경 66권 완독 현황", "Bible book completion")}>
        {ordered.map((book) => {
          const done = book.chapter_count > 0 && book.completed_count >= book.chapter_count;
          return (
            <li key={book.id}>
              <button
                type="button"
                className={`tp-book-chip${done ? " done" : ""}`}
                onClick={() => onPick(book)}
                aria-label={bi(
                  `${book.name_ko} ${done ? "완독" : "미완독"} — 아래 읽기표에서 보기`,
                  `${book.name_en} ${done ? "completed" : "not completed"} — jump to checklist`,
                )}
              >
                {bi(book.name_ko, book.name_en)}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
