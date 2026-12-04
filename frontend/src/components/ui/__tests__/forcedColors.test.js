import { readFileSync } from 'node:fs';

// jsdom cannot show a page in Windows high contrast mode. This only keeps the rules from being
// deleted by mistake; how they look was checked (or not) in a browser by a person.
const FILES = {
  RadioGroup: ['../Radio/RadioGroup.module.css', ['Highlight', 'GrayText']],
  ProgressBar: ['../ProgressBar/ProgressBar.module.css', ['Highlight']],
  ProgressSteps: ['../ProgressSteps/ProgressSteps.module.css', ['Highlight', 'GrayText']],
  Calendar: ['../Calendar/Calendar.module.css', ['Highlight', 'HighlightText', 'GrayText']],
  Select: ['../Select/Select.module.css', ['Highlight', 'HighlightText', 'GrayText']],
  Icon: ['../Icon/Icon.module.css', ['CanvasText']],
};

describe('forced-colors rules', () => {
  test.each(Object.entries(FILES))('%s has a forced-colors rule', (_, [path, colours]) => {
    const css = readFileSync(new URL(path, import.meta.url), 'utf8');
    const start = css.indexOf('@media (forced-colors: active)');
    expect(start).toBeGreaterThan(-1);
    const rule = css.slice(start);
    for (const colour of colours) expect(rule).toContain(colour);
  });
});
