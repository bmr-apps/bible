import { Routes, Route, Link } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import { Layout } from './components/Layout';
import { ChecklistPage } from './pages/ChecklistPage';
import { GoalPage } from './pages/GoalPage';
import { GratitudePage } from './pages/GratitudePage';
import { HomePage } from './pages/HomePage';
import { ImportPage } from './pages/ImportPage';
import { LoginPage } from './pages/LoginPage';
import { MessagesPage } from './pages/MessagesPage';
import { MeditationDetailPage, MeditationPage } from './pages/MeditationPage';
import { PeoplePage } from './pages/PeoplePage';
import { PersonPage } from './pages/PersonPage';
import { PrayerPage } from './pages/PrayerPage';
import { QnaDetailPage, QnaPage } from './pages/QnaPage';
import { QuizPage } from './pages/QuizPage';
import { ReadPage } from './pages/ReadPage';
import { VerseDrawPage } from './pages/VerseDrawPage';
import { ROUTES } from './lib/routes';

function NotFound() {
  return (
    <div className="page">
      <section className="card panel empty">
        <h2>페이지를 찾을 수 없어요</h2>
        <p className="muted">주소를 확인하거나 홈으로 돌아가 주세요.</p>
        <Link className="primary-btn" to={ROUTES.home}>
          홈으로
        </Link>
      </section>
    </div>
  );
}

export default function App() {
  const { status, notice } = useAuth();

  if (status === 'loading') {
    return (
      <div className="boot-screen" role="status" aria-live="polite">
        <div className="brand-mark big" aria-hidden="true">
          ✧
        </div>
        <p>별무리 성경읽기를 준비하고 있어요…</p>
        <p className="boot-hint">처음 여는 화면은 잠시 걸릴 수 있어요. 조금만 기다려 주세요.</p>
      </div>
    );
  }

  if (status === 'anonymous') {
    return <LoginPage />;
  }

  return (
    <>
      {notice && (
        <div className="app-notice" role="status">
          {notice}
        </div>
      )}
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="checklist" element={<ChecklistPage />} />
          <Route path="read" element={<ReadPage />} />
          <Route path="read/:bookId/:chapterNumber" element={<ReadPage />} />
          <Route path="goal" element={<GoalPage />} />
          <Route path="gratitude" element={<GratitudePage />} />
          <Route path="gratitude/challenge" element={<GratitudePage />} />
          <Route path="meditation" element={<MeditationPage />} />
          <Route path="meditation/:postId" element={<MeditationDetailPage />} />
          <Route path="prayers" element={<PrayerPage />} />
          <Route path="verse-draw" element={<VerseDrawPage />} />
          <Route path="qna" element={<QnaPage />} />
          <Route path="qna/:questionId" element={<QnaDetailPage />} />
          <Route path="quiz" element={<QuizPage />} />
          <Route path="people" element={<PeoplePage />} />
          <Route path="people/:userId" element={<PersonPage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route path="messages/:conversationId" element={<MessagesPage />} />
          <Route path="admin/import" element={<ImportPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </>
  );
}
