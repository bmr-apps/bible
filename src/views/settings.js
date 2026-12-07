// 설정 — 글자 크기, 번역 표시, 계정, 오프라인 저장, 기록 관리
import { h, clear, toast, confirmBox } from '../ui.js';
import { state, setSettings, localReset } from '../state.js';
import { prefetchAll } from '../data.js';

export function renderSettings(root, ctx) {
  root.append(h('div', { class: 'page-head' }, h('div', null, h('span', { class: 'eyebrow', text: '설정' }), h('h1', { class: 'h1', text: '내 읽기 설정' }))));

  // 읽기
  const fontRow = h('div', { class: 'row wrap' },
    ...[1, 2, 3, 4, 5].map((n) => h('button', {
      class: 'btn small ' + ((state.settings.font || 2) === n ? 'primary' : ''), type: 'button',
      on: { click: (e) => { setSettings({ font: n }); for (const b of fontRow.children) b.className = 'btn small'; e.currentTarget.className = 'btn small primary'; } },
    }, '가'.repeat(Math.min(3, Math.ceil(n / 2))) + ' ' + n)),
  );
  const transSel = h('select', null,
    h('option', { value: 'both', selected: state.settings.trans === 'both' }, '한글 + 영어 함께'),
    h('option', { value: 'kr', selected: state.settings.trans === 'kr' }, '한글만 (개역한글)'),
    h('option', { value: 'en', selected: state.settings.trans === 'en' }, '영어만 (BSB)'),
  );
  transSel.addEventListener('change', () => setSettings({ trans: transSel.value }));

  root.append(h('section', { class: 'card' },
    h('h2', { class: 'h3' }, '📖 읽기'),
    h('label', { class: 'field' }, '본문 글자 크기'), fontRow,
    h('label', { class: 'field' }, '번역 표시'), transSel,
    h('p', { class: 'hint', text: '읽기 화면 위쪽 A− / A+ 로도 바로 바꿀 수 있어요.' }),
  ));

  // 계정
  root.append(h('section', { class: 'card mt' },
    h('h2', { class: 'h3' }, '👤 계정'),
    h('p', { class: 'small-txt mt', text: state.user ? `${state.user.email} 로 로그인했어요. 읽기 기록·묵상 노트가 계정에도 저장됩니다.` : '로그인하지 않아도 읽기·묵상은 이 기기에 저장돼요. 로그인하면 기기 기록을 계정과 합치고, 공동체 방과 AI 도우미를 쓸 수 있어요.' }),
    h('div', { class: 'btn-row mt' },
      state.user
        ? h('button', { class: 'btn', type: 'button', on: { click: async () => { const r = await ctx.syncNow(); toast(r?.ok ? '계정과 맞췄어요' : '동기화하지 못했어요', r?.ok ? 'good' : 'bad'); } } }, '지금 동기화')
        : h('button', { class: 'btn primary', type: 'button', on: { click: () => ctx.openAccount() } }, '로그인 / 계정'),
      state.user ? h('button', { class: 'btn ghost', type: 'button', on: { click: () => ctx.logout() } }, '로그아웃') : null,
    ),
    state.syncedAt ? h('p', { class: 'hint', text: '마지막 동기화: ' + new Date(state.syncedAt).toLocaleString('ko-KR') }) : null,
  ));

  // 오프라인
  const prog = h('progress', { class: 'bar thin', value: 0, max: 66 });
  const progTxt = h('p', { class: 'tiny muted' });
  root.append(h('section', { class: 'card mt' },
    h('h2', { class: 'h3' }, '📥 오프라인 저장'),
    h('p', { class: 'small-txt mt', text: '성경 66권 전체(약 11MB)를 이 기기에 받아 두면, 인터넷이 없어도 읽고 전체 검색을 바로 할 수 있어요.' }),
    h('div', { class: 'btn-row mt' },
      h('button', {
        class: 'btn', type: 'button',
        on: { click: async (e) => {
          const btn = e.currentTarget; btn.disabled = true; btn.textContent = '받는 중…';
          await prefetchAll(ctx.index, (n, total) => { prog.value = n; prog.max = total; progTxt.textContent = `${n}/${total}권 받았어요`; });
          btn.textContent = '다시 받기'; btn.disabled = false; toast('성경 전체를 받아 두었어요', 'good');
        } },
      }, '성경 전체 받기'),
    ),
    h('div', { class: 'mt' }, prog, progTxt),
  ));

  // 기록 관리
  root.append(h('section', { class: 'card mt' },
    h('h2', { class: 'h3' }, '🗂 기록 관리'),
    h('p', { class: 'small-txt mt', text: `이 기기에 완독 ${Object.keys(state.done).length}장, 형광펜 ${Object.keys(state.hl).length}곳, 북마크 ${Object.keys(state.bm).length}곳, 묵상 ${state.notes.length}개가 저장되어 있어요.` }),
    h('div', { class: 'btn-row mt' },
      h('button', {
        class: 'btn ghost', type: 'button',
        on: { click: async () => {
          if (!(await confirmBox('기기 기록 지우기', '이 기기에 저장된 읽기 진도·형광펜·북마크·묵상 노트를 지웁니다. 계정에 저장된 기록은 그대로 남아 있어요. 계속할까요?', '지우기', true))) return;
          localReset();
          toast('이 기기 기록을 지웠어요');
          ctx.rerender();
        } },
      }, '이 기기 기록 지우기'),
    ),
  ));

  // 안내
  root.append(h('section', { class: 'card mt' },
    h('h2', { class: 'h3' }, 'ℹ️ 안내'),
    h('ul', { class: 'small-txt mt' },
      h('li', null, '성경 본문 — 개역한글(KRV, 1961)은 저작권이 만료된 퍼블릭 도메인 본문입니다.'),
      h('li', null, '영어 대역 — Berean Standard Bible(BSB, 2023)은 퍼블릭 도메인입니다.'),
      h('li', null, '맥체인 일독표 — Robert Murray M’Cheyne(1842)의 달력으로, Ben Edgington의 M’Cheyne Calendar(edginet.org) 자료를 확인해 넣었습니다.'),
      h('li', null, '본문은 앱에 내장되어 있어 인터넷이 느리거나 끊겨도 읽을 수 있어요. 읽기 기록은 기기에 먼저 저장되고, 로그인하면 계정과 합쳐집니다.'),
    ),
    h('p', { class: 'tiny muted mt' }, '별무리학교 BMR APPS · apps.bmrschool.net/bible/'),
  ));
}
