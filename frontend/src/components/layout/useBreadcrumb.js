import { createContext, useContext, useEffect } from 'react';

// The shell holds the current breadcrumb; a page sets it with useBreadcrumb.
export const BreadcrumbContext = createContext(() => {});

/**
 * A page sets its breadcrumb in the top bar: useBreadcrumb([{ label: 'Students', to: '/students' },
 * { label: student.fullName }]). Every item but the last is a link (`to`); the last one is the
 * current page. No call, or an empty list: no breadcrumb (top-level pages such as Home). It is
 * cleared when the page unmounts. A new array on every render is fine.
 */
export function useBreadcrumb(items) {
  const setItems = useContext(BreadcrumbContext);
  const key = JSON.stringify(items ?? []);
  useEffect(() => {
    setItems(JSON.parse(key));
    return () => setItems([]);
  }, [key, setItems]);
}
