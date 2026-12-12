import {renderVowelMap} from './ipa-chart.mjs';
import {setupVowelStudy} from './vowel-study.mjs';

function shuffled(values) {
  const remaining = [...values];
  for (let i = remaining.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
  }
  return remaining;
}

export function setupVowelListening(root, chart, data, {play, stop, onModeChange}) {
  const get = (name) => root.querySelector('#vowel-listen-' + name);
  const map = get('map');
  const mode = get('bank');
  const speed = get('speed');
  const playButton = get('play');
  const nextButton = get('next');
  const answer = get('answer');
  const feedback = get('feedback');
  const verdict = get('verdict');
  const verdictIcon = get('verdict-icon');
  const verdictText = get('verdict-text');
  const progress = get('progress');
  const groups = get('groups');
  const reference = get('reference');
  const isolated = get('isolated');
  const isolatedSource = get('isolated-source');
  const studyAnswer = get('study-answer');
  const study = setupVowelStudy(get('study'), {
    play: (url, label) => play(url, label, false, null, 1, Number(speed.value)),
    stop,
  });
  let listeningMode = 'quiz';
  let quizPlayback = 0;
  let question, heard, answered, playing, isolatedSample;
  let round = [], correct = 0, total = 0;
  let choices = new Map();
  const buttons = new Map();
  let lastKey = null;

  function setMode(nextMode, updateHash = false) {
    if (nextMode === listeningMode) return;
    stop();
    if (playing) {
      quizPlayback++;
      playing = false;
      playButton.disabled = false;
      for (const button of buttons.values()) button.disabled = !heard || answered;
    }
    listeningMode = nextMode;
    for (const name of ['quiz', 'study']) {
      const active = name === nextMode;
      get(name).hidden = !active;
      get(name + '-mode').setAttribute('aria-pressed', String(active));
    }
    if (updateHash) onModeChange(nextMode);
  }

  function showProgress() {
    progress.textContent = choices.size + ' 类 · 答对 ' + correct + ' / ' + total;
  }

  function reveal(key) {
    if (!heard || answered || playing) return;
    answered = true;
    const match = question.key === key;
    total++;
    if (match) correct++;
    showProgress();
    for (const [value, button] of buttons) {
      if (value === question.key) {
        button.dataset.answer = 'correct';
        button.setAttribute('aria-label', choices.get(value).label + '，正确答案');
      } else if (!match && value === key) {
        button.dataset.answer = 'incorrect';
        button.setAttribute('aria-label', choices.get(value).label + '，你的选择，答错');
      }
      button.disabled = true;
    }
    const source = document.createElement('a');
    source.href = question.clip.source;
    source.target = '_blank';
    source.rel = 'noreferrer';
    source.textContent = '录音来源';
    source.title = question.clip.credit;
    feedback.dataset.result = match ? 'correct' : 'incorrect';
    verdictIcon.textContent = match ? '✓' : '×';
    verdictText.textContent = match ? '答对了' : '答错了';
    verdict.hidden = false;
    answer.replaceChildren(
      document.createTextNode(`${match ? '' : `你选了 ${choices.get(key).label}。 `}答案是 ${question.label} · ${question.clip.hint}（${question.language}）。 `),
      source
    );
    const samples = question.isolated ?? [];
    isolatedSample = samples[Math.floor(Math.random() * samples.length)];
    reference.hidden = !isolatedSample;
    if (isolatedSample) {
      isolatedSource.href = isolatedSample.source;
      isolatedSource.textContent = isolatedSample.credit;
    }
    nextButton.disabled = false;
    studyAnswer.hidden = false;
    nextButton.focus({preventScroll: true});
    feedback.scrollIntoView({block: 'nearest'});
  }

  function next() {
    stop();
    if (!round.length) {
      round = shuffled(choices.keys());
      if (round.length > 1 && round[0] === lastKey) [round[0], round[1]] = [round[1], round[0]];
    }
    const key = round.shift();
    const choice = choices.get(key);
    question = choice.variants[Math.floor(Math.random() * choice.variants.length)];
    lastKey = key;
    heard = answered = playing = false;
    for (const [option, button] of buttons) {
      delete button.dataset.answer;
      button.setAttribute('aria-label', '选择 ' + choices.get(option).label);
      button.disabled = true;
    }
    delete feedback.dataset.result;
    verdict.hidden = true;
    playButton.disabled = false;
    playButton.textContent = '播放题目';
    nextButton.disabled = true;
    reference.hidden = true;
    studyAnswer.hidden = true;
    answer.textContent = '先播放，再选出你听到的元音或韵母。';
  }

  function option(key, onMap = false) {
    const {label, symbol} = choices.get(key);
    const button = document.createElement('button');
    button.type = 'button';
    if (onMap) button.className = 'ipa-chart-button ipa-chart-glyph';
    button.textContent = onMap ? symbol : label;
    button.setAttribute('aria-label', '选择 ' + label);
    button.onclick = () => reveal(key);
    buttons.set(key, button);
    return button;
  }

  function changeBank() {
    const active = data.banks.filter(bank => mode.value === 'mixed' || bank.id === mode.value);
    choices = new Map();
    const grouped = new Map();
    for (const bank of active) {
      for (const item of bank.items) {
        const key = item.group ? bank.id + ':' + item.symbol : item.symbol;
        if (!choices.has(key)) {
          const label = item.label ?? '[' + item.symbol + ']';
          choices.set(key, {label, symbol: item.symbol, variants: [], recordings: []});
          if (item.group) {
            if (!grouped.has(item.group)) grouped.set(item.group, []);
            grouped.get(item.group).push(key);
          }
        }
        const choice = choices.get(key);
        for (const clip of item.clips) {
          choice.variants.push({...item, key, label: choice.label, clip, language: bank.label});
        }
        for (const clip of [...item.clips, ...(item.examples ?? [])]) {
          choice.recordings.push({clip, kind: '例词', language: bank.label});
        }
        for (const clip of item.isolated ?? []) {
          choice.recordings.push({clip, kind: '单独元音', language: bank.label});
        }
      }
    }
    get('note').textContent = mode.value === 'mixed'
      ? '英语听单词里的目标元音，普通话听整个韵母。两种语言在舌位图上共用相同的 IPA 符号。'
      : active[0].note;
    buttons.clear();
    renderVowelMap(map, chart.vowels, key => option(key, true), key => choices.has(key));
    groups.replaceChildren();
    for (const [label, keys] of grouped) {
      const row = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = label;
      row.append(legend, ...keys.map(key => option(key)));
      groups.append(row);
    }
    round = [];
    lastKey = null;
    correct = total = 0;
    showProgress();
    study.update(choices);
    next();
  }

  mode.replaceChildren(...data.banks.map(bank => new Option(bank.label, bank.id)));
  if (data.banks.length > 1) mode.append(new Option('混合题库', 'mixed'));
  mode.onchange = changeBank;
  get('quiz-mode').onclick = () => setMode('quiz', true);
  get('study-mode').onclick = () => setMode('study', true);
  studyAnswer.onclick = () => {
    setMode('study', true);
    study.select(question.key);
    root.querySelector('#vowel-study-main').focus();
  };
  playButton.onclick = async () => {
    const current = question;
    const ticket = ++quizPlayback;
    playing = true;
    playButton.disabled = true;
    for (const button of buttons.values()) button.disabled = true;
    try {
      await play(current.clip.url, '元音听辨题目', false, null, 1, Number(speed.value));
      if (current !== question || ticket !== quizPlayback) return;
      heard = true;
      if (!answered) answer.textContent = '你听到的是哪一个？';
    } catch (error) {
      if (current !== question || ticket !== quizPlayback) return;
      if (!answered) answer.textContent = error.message;
    } finally {
      if (current === question && ticket === quizPlayback) {
        playing = false;
        playButton.disabled = false;
        if (heard) playButton.textContent = '重听题目';
        for (const button of buttons.values()) button.disabled = !heard || answered;
      }
    }
  };
  nextButton.onclick = () => {
    next();
    void playButton.onclick();
  };
  isolated.onclick = () => {
    const current = question;
    if (!answered || !isolatedSample) return;
    play(isolatedSample.url, '单独听元音示例').catch(error => {
      if (current === question) answer.append(' ' + error.message);
    });
  };
  changeBank();
  return setMode;
}
