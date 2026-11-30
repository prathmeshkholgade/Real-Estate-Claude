import { Link } from 'react-router';
import { commonMessages } from '@real-estate/shared';
import styles from './NotFound.module.css';

export default function NotFound() {
  return (
    <main className={styles.page}>
      <h1 className={styles.title}>Page not found</h1>
      <p className={styles.text}>{commonMessages.routeNotFound}</p>
      <Link className={styles.link} to="/">
        Go to the home page
      </Link>
    </main>
  );
}
