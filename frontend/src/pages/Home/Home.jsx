import styles from './Home.module.css';

// Placeholder until the Figma home page is built (AUTH-Q-003). It sits inside the app shell
// (components/layout/AppShell), which has the Log out in the user menu.
export default function Home() {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Real Estate</h1>
      <p className={styles.text}>The project foundation is running.</p>
    </div>
  );
}
