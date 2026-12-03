// Fills {name} placeholders of a shared message: formatMessage('Try again at {time}', { time: '10:45 AM' }).
// A placeholder without a value is left as it is, so a missing value is visible in tests.
export const formatMessage = (template, values = {}) =>
  template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.hasOwn(values, key) && values[key] != null ? String(values[key]) : match,
  );
