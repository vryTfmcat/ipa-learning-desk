export function setupVowelStudy(root, {play, stop}) {
  const main = root.querySelector('#vowel-study-main');
  const other = root.querySelector('#vowel-study-other');
  const results = root.querySelector('#vowel-study-results');
  const status = root.querySelector('#vowel-study-status');
  let choices = new Map();
  let playback = 0;

  function clearStatus() {
    playback++;
    status.hidden = true;
    status.textContent = '';
  }

  function recordingRow({clip, kind, language}, label, isolatedIndex) {
    const row = document.createElement('li');
    const text = clip.hint ?? '单独元音 ' + isolatedIndex;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '▶ ' + text;
    button.setAttribute('aria-label', `播放 ${label} · ${text} · ${clip.credit}`);
    const credit = document.createElement('a');
    credit.textContent = clip.credit;
    credit.href = clip.source;
    credit.target = '_blank';
    credit.rel = 'noreferrer';
    const metadata = document.createElement('small');
    metadata.append(language + ' · ' + kind + ' · ', credit);
    row.append(button, metadata);
    button.onclick = async () => {
      clearStatus();
      const ticket = playback;
      try {
        await play(clip.url, `${label} · ${text}`);
      } catch (error) {
        if (ticket === playback) {
          status.textContent = error.message;
          status.hidden = false;
        }
      }
    };
    return row;
  }

  function card(key) {
    const {label, recordings} = choices.get(key);
    const section = document.createElement('section');
    section.className = 'vowel-study-card';
    const heading = document.createElement('h3');
    const shortCount = recordings.filter(entry => entry.kind !== '单独元音').length;
    heading.textContent = label;
    const count = document.createElement('small');
    count.textContent = shortCount + ' 段词或音节录音';
    const list = document.createElement('ul');
    let isolatedIndex = 0;
    for (const recording of recordings) {
      if (recording.kind === '单独元音') isolatedIndex++;
      list.append(recordingRow(recording, label, isolatedIndex));
    }
    section.append(heading, count, list);
    return section;
  }

  function render(stopAudio = true) {
    if (stopAudio) stop();
    clearStatus();
    if (other.value === main.value) other.value = '';
    for (const option of other.options) option.disabled = option.value === main.value;
    results.replaceChildren(card(main.value), ...(other.value ? [card(other.value)] : []));
  }

  main.onchange = other.onchange = () => render();
  return {
    update(itemChoices) {
      choices = itemChoices;
      const previous = main.value;
      const previousOther = other.value;
      const options = () => Array.from(choices, ([key, choice]) => {
        const hint = choice.recordings[0].clip.hint;
        return new Option(hint ? choice.label + ' · ' + hint : choice.label, key);
      });
      main.replaceChildren(...options());
      other.replaceChildren(new Option('不选对照音', ''), ...options());
      if (choices.has(previous)) main.value = previous;
      else if (choices.has('i')) main.value = 'i';
      if (choices.has(previousOther)) other.value = previousOther;
      render(false);
    },
    select(key) {
      main.value = key;
      render();
    },
  };
}
