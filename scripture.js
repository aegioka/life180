import { books } from './books.js';
import { scriptureProxyUrl } from './scripture-config.js?v=firebase-niv';

export const nivEnabled = Boolean(scriptureProxyUrl);
const webBooks = new Map();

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

function reportUsage(event, token) {
  if (!token) return;
  if (!window.fums) {
    window.fumsData = window.fumsData || [];
    window.fums = function () { window.fumsData.push(arguments); };
    const script = document.createElement('script');
    script.src = 'https://pkg.api.bible/fumsV3.min.js';
    script.async = true;
    document.head.append(script);
  }
  window.fums(event, [token]);
}

const scriptureTags = new Set(['p', 'span', 'em', 'i', 'b', 'strong', 'br', 'sup', 'sub']);
const hiddenTags = new Set(['script', 'style', 'iframe', 'object', 'template', 'svg', 'math']);
const headingClasses = '.s,.s1,.s2,.s3,.ms,.ms1,.cl,.qa';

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
    if (element.classList.contains('v')) {
      element.classList.add('verse-number');
      element.dataset.verseNumber = node.dataset.number || node.textContent;
    }
    parent.append(element);
  }
  for (const child of node.childNodes) copyScripture(child, element ?? parent);
}

function indexVerses(section) {
  const walker = document.createTreeWalker(section, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  const entries = new Map();
  const fragments = [];
  let current;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      if (node.matches(headingClasses)) current = undefined;
      if (node.dataset.verseNumber) {
        const label = node.dataset.verseNumber.trim();
        current = { marker: node, nodes: [node] };
        entries.set(label, current);
        const bridge = /^(\d+)\s*[-–]\s*(\d+)$/.exec(label);
        if (bridge) {
          const first = Number(bridge[1]);
          const last = Number(bridge[2]);
          for (let number = first; number <= Math.min(last, first + 20); number++) {
            entries.set(String(number), current);
          }
        }
      }
    } else if (current && node.nodeValue.trim() && !node.parentElement.closest('.verse-number')) {
      fragments.push([node, current]);
    }
  }
  for (const [node, verse] of fragments) {
    const span = document.createElement('span');
    span.textContent = node.textContent;
    node.replaceWith(span);
    verse.nodes.push(span);
  }
  return entries;
}

function chaptersFor(day) {
  return day.passages.flatMap(({ book, first, last }) => Array.from({ length: last - first + 1 }, (_, offset) => {
    const number = first + offset;
    return { book, number, id: book + '.' + number, title: books[book].name + ' ' + number };
  }));
}

async function webChapter(section, { book, number }) {
  if (!webBooks.has(book)) {
    const request = fetch('./bible/' + book + '.json').then(response => {
      if (!response.ok) throw new Error('Could not load Scripture.');
      return response.json();
    }).catch(error => {
      webBooks.delete(book);
      throw error;
    });
    webBooks.set(book, request);
  }
  const text = await webBooks.get(book);
  let paragraph;
  for (const [verse, words, startsParagraph, note] of text[number]) {
    if (!paragraph || startsParagraph) {
      paragraph = document.createElement('p');
      section.append(paragraph);
    }
    const marker = document.createElement('sup');
    marker.className = 'verse-number';
    marker.textContent = verse;
    paragraph.append(marker, words + ' ');
    if (note) {
      const annotation = document.createElement('em');
      annotation.className = 'small muted';
      annotation.textContent = '[WEB note: ' + note + '] ';
      paragraph.append(annotation);
    }
  }
}

function setHighlight(verse, active) {
  for (const node of verse.nodes) node.classList.toggle('verse-active', active);
  if (active) verse.marker.setAttribute('aria-current', 'true');
  else verse.marker.removeAttribute('aria-current');
}

export function setupScripture(wrapper, day) {
  const chapters = chaptersFor(day);
  const reader = wrapper.querySelector('.reader-scroll');
  const picker = wrapper.querySelector('#chapter-select');
  const back = wrapper.querySelector('[data-chapter-nav="previous"]');
  const next = wrapper.querySelector('[data-chapter-nav="next"]');
  const position = wrapper.querySelector('.chapter-position');
  const copyright = wrapper.querySelector('.niv-copyright');
  const player = wrapper.querySelector('.audio-panel');
  const play = player?.querySelector('[data-play-chapter]');
  const audio = player?.querySelector('audio');
  const autoScroll = player?.querySelector('input[type="checkbox"]');
  const status = player?.querySelector('[role="status"]');
  const attribution = player?.querySelector('.audio-copyright');
  let index = 0;
  let revision = 0;
  let timecodes = [];
  let verses = new Map();
  let active;
  let audioToken;

  for (const { id, title } of chapters) picker.add(new Option(title, id));

  function followAudio(event) {
    if (!audio || !timecodes.length || !wrapper.isConnected) return;
    const cue = timecodes.findLast(({ start, end }) => start <= audio.currentTime && audio.currentTime < end);
    const nextVerse = cue && (verses.get(cue.verse) || verses.get(cue.verse.replace(/[a-z]$/i, '')));
    if (nextVerse !== active) {
      if (active) setHighlight(active, false);
      active = nextVerse;
      if (active) setHighlight(active, true);
    } else if (event?.type !== 'change') {
      return;
    }
    if (!active || !autoScroll.checked) return;

    const view = reader.getBoundingClientRect();
    const target = active.marker.getBoundingClientRect();
    if (target.top < view.top + 12 || target.bottom > view.top + view.height * .76) {
      reader.scrollTo({ top: reader.scrollTop + target.top - view.top - view.height * .25 });
    }
  }

  async function renderChapter(chapter, requested) {
    const loading = document.createElement('p');
    loading.textContent = 'Loading ' + chapter.title + '…';
    reader.replaceChildren(loading);
    const section = document.createElement('section');
    section.className = nivEnabled ? 'chapter niv-chapter api-bible-content' : 'chapter';
    const heading = document.createElement('h3');
    heading.textContent = chapter.title;
    section.append(heading);

    try {
      let data;
      if (nivEnabled) {
        data = await fromProxy('/chapter/' + chapter.id);
        if (data.id !== chapter.id || typeof data.html !== 'string') throw new Error('Could not load this NIV chapter.');
        const template = document.createElement('template');
        template.innerHTML = data.html;
        for (const node of template.content.childNodes) copyScripture(node, section);
      } else {
        await webChapter(section, chapter);
      }
      if (revision !== requested || !wrapper.isConnected) return;
      if (data) {
        verses = indexVerses(section);
        copyright.textContent = data.copyright;
      }
      reader.replaceChildren(section);
      if (data) reportUsage('trackView', data.fumsToken);
      followAudio();
    } catch (error) {
      if (revision !== requested || !wrapper.isConnected) return;
      const errorMessage = document.createElement('p');
      errorMessage.textContent = error.message || 'Scripture could not load.';
      const retry = document.createElement('button');
      retry.className = 'button secondary';
      retry.type = 'button';
      retry.textContent = 'Try again';
      retry.addEventListener('click', () => void renderChapter(chapter, requested));
      reader.replaceChildren(errorMessage, retry);
    }
  }

  function resetAudio() {
    if (!audio) return;
    audioToken = '';
    timecodes = [];
    if (active) setHighlight(active, false);
    active = undefined;
    if (audio.hasAttribute('src')) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    audio.hidden = true;
    play.hidden = false;
    play.disabled = false;
    status.textContent = '';
    attribution.textContent = '';
    autoScroll.disabled = true;
  }

  async function playChapter() {
    const chapter = chapters[index];
    const requested = revision;
    play.disabled = true;
    status.textContent = 'Loading ' + chapter.title + '…';
    try {
      const recording = await fromProxy('/audio/' + chapter.id);
      if (revision !== requested || !wrapper.isConnected) return;
      attribution.textContent = recording.copyright;
      audioToken = recording.fumsToken;
      timecodes = recording.timecodes ?? [];
      autoScroll.disabled = !timecodes.length;
      audio.src = proxyPath('/audio/' + chapter.id + '/stream');
      audio.setAttribute('aria-label', 'Listen to ' + chapter.title);
      audio.hidden = false;
      play.hidden = true;
      status.textContent = '';
      try {
        await audio.play();
      } catch (error) {
        if (revision !== requested) return;
        if (error.name === 'NotAllowedError') status.textContent = 'Press play in the audio controls.';
        else if (error.name !== 'AbortError' && !audio.error) throw error;
      }
    } catch (error) {
      if (revision !== requested || !wrapper.isConnected) return;
      play.hidden = false;
      play.disabled = false;
      status.textContent = error.message || 'Audio could not load. Please try again.';
    }
  }

  function selectChapter(newIndex, keepPlaying = Boolean(audio && !audio.paused)) {
    if (newIndex < 0 || newIndex >= chapters.length) return;
    index = newIndex;
    const chapter = chapters[index];
    revision++;
    verses = new Map();
    if (copyright) copyright.textContent = '';
    resetAudio();
    picker.value = chapter.id;
    back.disabled = index === 0;
    next.disabled = index === chapters.length - 1;
    position.textContent = (index + 1) + ' of ' + chapters.length;
    const query = encodeURIComponent(chapter.title);
    const esv = wrapper.querySelector('[data-translation="esv"]');
    const niv = wrapper.querySelector('[data-translation="niv"]');
    if (esv) esv.href = 'https://www.esv.org/' + query + '/';
    if (niv) niv.href = 'https://www.biblegateway.com/passage/?search=' + query + '&version=NIV';
    void renderChapter(chapter, revision);
    if (keepPlaying) void playChapter();
  }

  back.addEventListener('click', () => selectChapter(index - 1));
  next.addEventListener('click', () => selectChapter(index + 1));
  picker.addEventListener('change', () => selectChapter(picker.selectedIndex));
  if (audio) {
    play.addEventListener('click', playChapter);
    audio.addEventListener('timeupdate', followAudio);
    audio.addEventListener('seeked', followAudio);
    autoScroll.addEventListener('change', followAudio);
    audio.addEventListener('playing', () => {
      status.textContent = timecodes.length ? '' : 'Verse timing is unavailable for this chapter.';
      reportUsage('trackListen', audioToken);
      audioToken = '';
      followAudio();
    });
    audio.addEventListener('error', () => {
      if (!audio.hasAttribute('src')) return;
      resetAudio();
      status.textContent = 'Audio could not play. Select Play chapter to try again.';
    });
    audio.addEventListener('ended', () => selectChapter(index + 1, true));
  }
  selectChapter(0);
}
