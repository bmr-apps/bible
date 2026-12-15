import { useAuth } from '../auth/AuthContext';

export function LoginPage() {
  const { loginGoogle, error } = useAuth();

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-mark" aria-hidden="true">
          ✧
        </div>
        <p className="eyebrow">별무리학교</p>
        <h1>별무리 성경읽기</h1>
        <p className="login-copy">천천히 한 장씩. 함께 성경을 읽고 기록해요.</p>

        {error && (
          <div className="alert alert-error" role="alert">
            <p>{error}</p>
          </div>
        )}

        <button type="button" className="primary-btn login-google" onClick={() => void loginGoogle()}>
          구글로 로그인
        </button>
        <p className="login-note">@bmrschool.org 계정만 사용할 수 있습니다.</p>
        <p className="login-foot">
          BMR APPS 공용 계정으로 로그인합니다. 로그인 화면이 보이지 않으면 페이지를 새로고침하거나 학교
          운영자에게 문의해 주세요.
        </p>
      </div>
    </div>
  );
}
