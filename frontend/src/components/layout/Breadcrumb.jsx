import { Link } from 'react-router';
import { layoutMessages } from '@real-estate/shared';
import separatorIcon from '../../assets/shell/icon-chevron-right.svg';
import styles from './Breadcrumb.module.css';

/** Figma "Breadcrumb": links in brand blue, the last item is the current page in dark text. */
export function Breadcrumb({ items }) {
  if (!items?.length) return null;
  return (
    <nav aria-label={layoutMessages.breadcrumb} className={styles.breadcrumb}>
      <ol className={styles.list}>
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            <li
              key={`${index}-${item.label}`}
              className={[
                styles.item,
                isLast && styles.last,
                // A phone shows only the parent link and the current page.
                index < items.length - 2 && styles.hideOnPhone,
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {isLast || !item.to ? (
                <span className={styles.current} aria-current={isLast ? 'page' : undefined}>
                  {item.label}
                </span>
              ) : (
                <Link to={item.to} className={styles.link}>
                  {item.label}
                </Link>
              )}
              {!isLast && (
                <img
                  src={separatorIcon}
                  alt=""
                  width="16"
                  height="16"
                  className={styles.separator}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
