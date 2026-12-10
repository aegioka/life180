import { books } from './books.js';
import { scriptureProxyUrl } from './scripture-config.js?v=firebase-niv';

export const nivEnabled = Boolean(scriptureProxyUrl);

function proxyPath(path) {
  return scriptureProxyUrl.replace(/\/$/, '') + path;
}

async function fromProxy(path) {
  const response = await fetch(proxyPath(path), { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || 'The NIV service is temporarily unavailable.');
  }
  return response.json();
}

function reportUsage(event, tokens) {
  if (!tokens.length) return;
  if (!window.fums) {
    window.fumsData = window.fumsData || [];
    window.fums = function () { window.fumsData.push(arguments); };
    const script = document.createElement('script');
    script.src = 'https://pkg.api.bible/fumsV3.min.js';
    script.async = true;
    document.head.append(script);
  }
  window.fums(event, tokens);
}

const scriptureTags = new Set(['p', 'span', 'em', 'i', 'b', 'strong', 'br', 'sup', 'sub']);
const hiddenTags = new Set(['script', 'style', 'iframe', 'object', 'template', 'svg', 'math']);

function copyScripture(node, parent) {
  if (node.nodeType === Node.TEXT_NODE) {
    parent.append(node.textContent);
    return;
  }
  const tag = node.localName;
  if (!tag || hiddenTags.has(tag)) return;
  const element = scriptureTags.has(tag) ? document.createElement(tag) : null;
  if (element) {
    element.className = [...node.classList].filter(name => /^([a-z]{1,4}[1-4]?|chapter-number|verse-number)$/.test(name)).join(' ');
    if (element.classList.contains('v')) element.classList.add('verse-number');
    parent.append(element);
  }
  for (const child of node.childNodes) copyScripture(child, element ?? parent);
}

export function chaptersFor(day) {
  return day.passages.flatMap(({ book, first, last }) => Array.from({ length: last - first + 1 }, (_, offset) => {
    const number = first + offset;
    return { id: book + '.' + number, anchor: 'chapter-' + book + '-' + number, title: books[book].name + ' ' + number };
  }));
}

export async function renderNivReading(wrapper, day) {
  const { chapters } = await fromProxy('/reading/' + day.number);
  if (!wrapper.isConnected) return;
  const requested = chaptersFor(day);
  if (!Array.isArray(chapters) || chapters.length !== requested.length ||
      chapters.some((chapter, index) => chapter.id !== requested[index].id || typeof chapter.html !== 'string')) {
    throw new Error('The NIV service did not return the complete reading.');
  }

  const content = document.createDocumentFragment();
  const options = [new Option('Jump to chapter', '')];
  for (const [index, chapter] of chapters.entries()) {
    const { anchor, title } = requested[index];
    const section = document.createElement('section');
    section.className = 'chapter niv-chapter api-bible-content';
    section.id = anchor;
    const heading = document.createElement('h3');
    heading.textContent = title;
    section.append(heading);
    const template = document.createElement('template');
    template.innerHTML = chapter.html;
    for (const node of template.content.childNodes) copyScripture(node, section);
    content.append(section);
    options.push(new Option(title, anchor));
  }
  wrapper.querySelector('.reader-scroll').replaceChildren(content);
  const selector = wrapper.querySelector('#chapter-select');
  selector.replaceChildren(...options);
  selector.disabled = false;
  wrapper.querySelector('.niv-copyright').textContent = [...new Set(chapters.map(chapter => chapter.copyright))].join(' ');
  reportUsage('trackView', chapters.map(chapter => chapter.fumsToken).filter(Boolean));
}

export function setupAudio(wrapper, day) {
  const player = wrapper.querySelector('.audio-panel');
  if (!player) return;
  const chapters = chaptersFor(day);
  const picker = player.querySelector('select');
  const button = player.querySelector('button');
  const audio = player.querySelector('audio');
  const status = player.querySelector('[role="status"]');
  const attribution = player.querySelector('.audio-copyright');
  let generation = 0;
  let token = '';

  for (const { id, title } of chapters) picker.add(new Option(title, id));

  function selectChapter() {
    generation++;
    token = '';
    if (audio.hasAttribute('src')) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    audio.hidden = true;
    button.hidden = false;
    button.disabled = false;
    status.textContent = '';
    attribution.textContent = '';
  }

  async function playChapter() {
    const revision = ++generation;
    const id = picker.value;
    const title = picker.selectedOptions[0].text;
    button.disabled = true;
    status.textContent = 'Loading ' + title + '…';
    try {
      const recording = await fromProxy('/audio/' + id);
      if (revision !== generation || !wrapper.isConnected) return;
      attribution.textContent = recording.copyright;
      token = recording.fumsToken;
      audio.src = proxyPath('/audio/' + id + '/stream');
      audio.setAttribute('aria-label', 'Listen to ' + title);
      audio.hidden = false;
      button.hidden = true;
      status.textContent = '';
      try {
        await audio.play();
      } catch (error) {
        if (revision !== generation) return;
        if (error.name === 'NotAllowedError') status.textContent = 'Press play in the audio controls.';
        else if (error.name !== 'AbortError' && !audio.error) throw error;
      }
    } catch (error) {
      if (revision !== generation || !wrapper.isConnected) return;
      button.hidden = false;
      button.disabled = false;
      status.textContent = error.message || 'Audio could not load. Please try again.';
    }
  }

  picker.addEventListener('change', selectChapter);
  button.addEventListener('click', playChapter);
  audio.addEventListener('playing', () => {
    status.textContent = '';
    if (token) reportUsage('trackListen', [token]);
    token = '';
  });
  audio.addEventListener('error', () => {
    if (!audio.hasAttribute('src')) return;
    audio.hidden = true;
    button.hidden = false;
    button.disabled = false;
    status.textContent = 'Audio could not play. Select Play chapter to try again.';
  });
  audio.addEventListener('ended', () => {
    if (picker.selectedIndex + 1 >= chapters.length) return;
    picker.selectedIndex++;
    selectChapter();
    void playChapter();
  });
}
