import { useSelector } from 'react-redux';
import { authMessages } from '@real-estate/shared';
import { TertiaryButton } from '../../components/ui/index.js';
import { useLogout } from '../../modules/auth/hooks/useLogout.js';
import { selectIsAuthenticated } from '../../modules/auth/store/authSlice.js';
import styles from './Home.module.css';

// Placeholder until the Figma home page is built (AUTH-Q-003). Log out (AUTH-005, developer
// 2026-12-02): the Tertiary button, shown only while signed in, until the dashboard (AD-DSH-01)
// places it.
export default function Home() {
  const signedIn = useSelector(selectIsAuthenticated);
  const [logOut, { isLoading }] = useLogout();
  return (
    <main className={styles.page}>
      <h1 className={styles.title}>Real Estate</h1>
      <p className={styles.text}>The project foundation is running.</p>
      {signedIn && (
        <TertiaryButton size="M" className={styles.logOut} onClick={logOut} disabled={isLoading}>
          {authMessages.labels.logOut}
        </TertiaryButton>
      )}
    </main>
  );
}
