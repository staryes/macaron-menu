export function mountNameVote(root = document) {
  const form = root.querySelector('#naming-form');
  const dialog = root.querySelector('#review-dialog');
  if (!(form instanceof HTMLFormElement) || !(dialog instanceof HTMLDialogElement)) return;

  const checkboxes = [...form.querySelectorAll('input[type="checkbox"]')];
  const suggestion = form.querySelector('#suggestion');
  const honeypot = form.querySelector('#contact-website');
  const reviewButton = root.querySelector('#review-button');
  const submitButton = root.querySelector('#submit-ballot');
  const selectionCount = root.querySelector('#selection-count');
  const groupCount = root.querySelector('#group-count');
  const reviewSelections = root.querySelector('#review-selections');
  const formError = root.querySelector('#form-error');
  const submissionMessage = root.querySelector('#submission-message');
  const storageKey = `enki-ballot:${form.dataset.campaign}`;
  let sending = false;
  let submitted = false;
  let submissionId = crypto.randomUUID();
  let endpoint = null;
  let tokenEndpoint = null;
  let voteToken = null;
  let tokenRequest = null;
  let activeRequest = null;
  const lifecycle = new AbortController();

  const mobileNavigation = root.querySelector('.mobile-navigation');
  mobileNavigation?.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => mobileNavigation.removeAttribute('open'), { signal: lifecycle.signal });
  });

  if (form.dataset.voteEndpoint) {
    const candidateEndpoint = new URL(form.dataset.voteEndpoint, location.href);
    if (candidateEndpoint.origin === location.origin) {
      endpoint = candidateEndpoint;
      tokenEndpoint = new URL('./name-vote-token', candidateEndpoint);
    }
  }

  // The server checks this signed "page opened at" stamp for a minimum fill time.
  function loadToken() {
    if (!tokenEndpoint) return Promise.resolve();
    tokenRequest ??= fetch(tokenEndpoint, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      signal: lifecycle.signal,
    }).then(async response => {
      if (!response.ok) return;
      const result = await response.json();
      if (typeof result.token === 'string') voteToken = result.token;
    }).catch(() => {}).finally(() => { tokenRequest = null; });
    return tokenRequest;
  }

  function currentBallot() {
    const choices = {};
    for (const checkbox of checkboxes) {
      if (checkbox.checked) (choices[checkbox.name] ??= []).push(checkbox.value);
    }
    return {
      campaign: form.dataset.campaign,
      submissionId,
      choices,
      suggestion: suggestion.value.trim(),
    };
  }

  function updateSelection() {
    const selected = checkboxes.filter(checkbox => checkbox.checked);
    const groups = new Set(selected.map(checkbox => checkbox.name));
    selectionCount.textContent = selected.length === 0 ? 'No names selected yet'
      : `${selected.length} ${selected.length === 1 ? 'name' : 'names'} selected`;
    groupCount.textContent = `${groups.size} of 7 companions explored`;
    reviewButton.disabled = false;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(currentBallot()));
    } catch {}
  }

  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
    if (saved?.campaign === form.dataset.campaign && saved.choices && typeof saved.choices === 'object') {
      for (const checkbox of checkboxes) {
        checkbox.checked = Array.isArray(saved.choices[checkbox.name]) && saved.choices[checkbox.name].includes(checkbox.value);
      }
      if (typeof saved.suggestion === 'string') suggestion.value = saved.suggestion.slice(0, 300);
      if (typeof saved.submissionId === 'string') submissionId = saved.submissionId;
    }
  } catch {}

  form.addEventListener('input', () => {
    if (submitted) {
      submitted = false;
      submissionId = crypto.randomUUID();
    }
    formError.hidden = true;
    updateSelection();
  }, { signal: lifecycle.signal });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const ballot = currentBallot();
    if (Object.keys(ballot.choices).length === 0) {
      formError.textContent = 'Choose at least one name before reviewing your ballot. You can skip any other group.';
      formError.hidden = false;
      checkboxes[0]?.focus();
      return;
    }
    const descriptionList = document.createElement('dl');
    for (const fieldset of form.querySelectorAll('fieldset')) {
      const group = document.createElement('div');
      group.className = 'review-row';
      const feature = document.createElement('dt');
      feature.textContent = fieldset.dataset.feature;
      const names = document.createElement('dd');
      names.textContent = ballot.choices[fieldset.dataset.group]?.join(', ') || 'Skipped';
      group.append(feature, names);
      descriptionList.append(group);
    }
    if (ballot.suggestion) {
      const group = document.createElement('div');
      group.className = 'review-row';
      const title = document.createElement('dt');
      title.textContent = 'Your idea';
      const value = document.createElement('dd');
      value.textContent = ballot.suggestion;
      group.append(title, value);
      descriptionList.append(group);
    }
    reviewSelections.replaceChildren(descriptionList);
    if (endpoint && !voteToken) loadToken();
    submissionMessage.hidden = true;
    root.querySelector('#review-note').textContent = endpoint
      ? 'Your choices will be saved for the Enki Atelier team in a private Google Sheet. We do not ask for your name or email.'
      : "Voting isn't open yet. You can save your choices for later.";
    submitButton.disabled = !endpoint || submitted;
    submitButton.textContent = submitted ? 'Ballot received' : endpoint ? 'Submit my votes' : 'Voting opens soon';
    dialog.showModal();
  }, { signal: lifecycle.signal });

  root.querySelector('#close-review').addEventListener('click', () => dialog.close(), { signal: lifecycle.signal });

  root.querySelector('#save-ballot').addEventListener('click', () => {
    const ballot = currentBallot();
    const lines = ['ENKI ATELIER - MY NAMING BALLOT', '', 'Saved choices; this file is not a submitted vote.', ''];
    for (const fieldset of form.querySelectorAll('fieldset')) {
      lines.push(`${fieldset.dataset.feature}: ${ballot.choices[fieldset.dataset.group]?.join(', ') || 'Skipped'}`);
    }
    if (ballot.suggestion) lines.push('', `Another idea: ${ballot.suggestion}`);
    const fileUrl = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
    const download = document.createElement('a');
    download.href = fileUrl;
    download.download = 'enki-my-naming-ballot.txt';
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);
  }, { signal: lifecycle.signal });

  submitButton.addEventListener('click', async () => {
    if (!endpoint || sending || submitted) return;
    sending = true;
    submitButton.disabled = true;
    submitButton.textContent = 'Sending your ballot...';
    submissionMessage.hidden = true;
    const controller = new AbortController();
    activeRequest = controller;
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      if (!voteToken) await loadToken();
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ ...currentBallot(), token: voteToken ?? '', website: honeypot?.value ?? '' }),
        signal: controller.signal,
      });
      if (response.status === 400) {
        // Possibly an old or missing stamp: fetch a new one for the next try.
        voteToken = null;
        loadToken();
      }
      if (!response.ok) throw new Error('Ballot was not accepted.');
      const receipt = await response.json();
      if (receipt.accepted !== true || typeof receipt.receipt !== 'string' || !receipt.receipt.trim()) {
        throw new Error('A vote receipt was not returned.');
      }
      submitted = true;
      submitButton.textContent = 'Ballot received';
      submissionMessage.textContent = 'Thank you. Your naming ballot has been saved for our team.';
      submissionMessage.hidden = false;
      try { sessionStorage.removeItem(storageKey); } catch {}
    } catch {
      submitButton.disabled = false;
      submitButton.textContent = 'Try sending again';
      submissionMessage.textContent = "We couldn't confirm your vote. Your choices are still here. Please try again or save your ballot.";
      submissionMessage.hidden = false;
    } finally {
      clearTimeout(timeout);
      sending = false;
      activeRequest = null;
    }
  }, { signal: lifecycle.signal });

  updateSelection();
  loadToken();
  return () => {
    lifecycle.abort();
    activeRequest?.abort();
    if (dialog.open) dialog.close();
  };
}
