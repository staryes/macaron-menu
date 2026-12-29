// Why an unconfirmed ballot was unlocked. The ballot keeps its ID, so the summary
// script still counts it once, whichever version reached the sheet first.
const countedOnce = ' This ballot only counts once: if an earlier try did reach us, that version is the one we count.';
const ballotChanged = 'The ballot has changed since you first sent your choices.';
const unlockNotes = {
  closed: `Voting was closed when you last tried, so we couldn't confirm your ballot. You can change your choices again, and this tab keeps them. Once voting is open, send them from here.${countedOnce}`,
  invalid: `${ballotChanged} Reload this page to see the current names, then check your choices and send them again.${countedOnce}`,
  reloaded: `${ballotChanged} Check your choices, then send them again.${countedOnce}`,
};

// Our API names the rejections that would repeat on every retry of the same ballot.
async function rejectionReason(response) {
  try {
    const reason = (await response.json()).data?.reason;
    return Object.hasOwn(unlockNotes, reason) ? reason : null;
  } catch {
    return null;
  }
}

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
  const ballotStatus = root.querySelector('#ballot-status');
  const storageKey = `enki-ballot:${form.dataset.campaign}`;
  // An unconfirmed POST may already have appended a row. Retry only its exact payload.
  let pending = null;
  // Set once such a ballot is unlocked for editing without ever being confirmed.
  let unlocked = null;
  let sending = false;
  let submitted = false;
  let submissionId = crypto.randomUUID();
  let endpoint = null;
  let tokenEndpoint = null;
  let voteToken = null;
  let tokenRequest = null;
  let tokenRejection = null;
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
      signal: typeof AbortSignal.any === 'function'
        ? AbortSignal.any([lifecycle.signal, AbortSignal.timeout(10000)]) : lifecycle.signal,
    }).then(async response => {
      tokenRejection = response.ok ? null : await rejectionReason(response);
      if (!response.ok) return;
      const result = await response.json();
      if (typeof result.token === 'string') voteToken = result.token;
    }).catch(() => { tokenRejection = null; }).finally(() => { tokenRequest = null; });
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

  function setSubmissionState() {
    const locked = sending || !!pending;
    for (const checkbox of checkboxes) checkbox.disabled = locked;
    suggestion.disabled = locked;
    reviewButton.disabled = sending;
    submitButton.disabled = !endpoint || sending || submitted;
    submitButton.textContent = sending ? 'Sending your ballot...' : submitted ? 'Ballot received'
      : !endpoint ? 'Voting opens soon' : pending ? 'Retry this ballot' : 'Submit my votes';
    ballotStatus.hidden = !locked && !submitted && !unlocked;
    const status = sending ? 'Sending your ballot...'
      : pending ? 'Your ballot may already have been saved. Review and retry these same choices to confirm it.'
      : submitted ? 'Ballot received.' : unlocked ? unlockNotes[unlocked] : '';
    // This runs on every edit; do not make screen readers repeat the same note.
    if (ballotStatus.textContent !== status) ballotStatus.textContent = status;
  }

  function saveDraft() {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(
        pending ? { ...pending, pending: true } : { ...currentBallot(), unlocked }));
    } catch {}
  }

  function updateSelection() {
    const selected = checkboxes.filter(checkbox => checkbox.checked);
    const groups = new Set(selected.map(checkbox => checkbox.name));
    selectionCount.textContent = selected.length === 0 ? 'No names selected yet'
      : `${selected.length} ${selected.length === 1 ? 'name' : 'names'} selected`;
    groupCount.textContent = `${groups.size} of 7 companions explored`;
    setSubmissionState();
    saveDraft();
  }

  function restoreChoices(ballot) {
    for (const checkbox of checkboxes) {
      const names = ballot.choices[checkbox.name];
      checkbox.checked = Array.isArray(names) && names.includes(checkbox.value);
    }
    if (typeof ballot.suggestion === 'string') suggestion.value = ballot.suggestion.slice(0, 300);
  }

  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
    if (saved?.campaign === form.dataset.campaign && saved.choices && typeof saved.choices === 'object') {
      restoreChoices(saved);
      if (typeof saved.submissionId === 'string') submissionId = saved.submissionId;
      if (Object.hasOwn(unlockNotes, saved.unlocked)) {
        unlocked = saved.unlocked === 'invalid' ? 'reloaded' : saved.unlocked;
      }
      if (saved.pending === true) {
        const restored = currentBallot();
        // Without the same choices or an open vote, there is nothing left to retry.
        if (JSON.stringify(restored.choices) !== JSON.stringify(saved.choices)) unlocked = 'reloaded';
        else if (!endpoint) unlocked = 'closed';
        else pending = restored;
      }
    }
  } catch {}

  form.addEventListener('input', () => {
    if (pending) return restoreChoices(pending);
    if (sending) return;
    if (submitted) {
      submitted = false;
      submissionId = crypto.randomUUID();
    }
    formError.hidden = true;
    updateSelection();
  }, { signal: lifecycle.signal });

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (sending) return;
    const ballot = pending ?? currentBallot();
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
    submissionMessage.hidden = !pending && !unlocked;
    submissionMessage.textContent = pending || unlocked ? ballotStatus.textContent : '';
    root.querySelector('#review-note').textContent = endpoint
      ? 'Your choices will be saved for the Enki Atelier team in a private Google Sheet. We do not ask for your name or email.'
      : "Voting isn't open yet. You can save your choices for later.";
    setSubmissionState();
    dialog.showModal();
  }, { signal: lifecycle.signal });

  root.querySelector('#close-review').addEventListener('click', () => dialog.close(), { signal: lifecycle.signal });

  root.querySelector('#save-ballot').addEventListener('click', () => {
    const ballot = pending ?? currentBallot();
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
    const ballot = pending ?? currentBallot();
    const retry = !!pending;
    pending = ballot;
    sending = true;
    setSubmissionState();
    submissionMessage.hidden = true;
    let attempted = false;
    let reason = null;
    const controller = new AbortController();
    activeRequest = controller;
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      if (!voteToken) {
        await loadToken();
        if (!voteToken) reason = tokenRejection;
      }
      if (lifecycle.signal.aborted || controller.signal.aborted || !voteToken) throw new Error('Token unavailable.');
      saveDraft();
      attempted = true;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ ...ballot, token: voteToken, website: honeypot?.value ?? '' }),
        signal: controller.signal,
      });
      // These rejections happen before append. They cannot rule out a previous write.
      if (!retry && [400, 403, 413, 415, 429, 503].includes(response.status)) pending = null;
      if (response.status === 400) {
        // Possibly an old or missing stamp: fetch a new one for the next try.
        voteToken = null;
        loadToken();
      }
      if (!response.ok) {
        reason = await rejectionReason(response);
        throw new Error('Ballot was not accepted.');
      }
      const receipt = await response.json();
      if (receipt.accepted !== true || receipt.receipt !== ballot.submissionId) {
        throw new Error('A vote receipt was not returned.');
      }
      if (lifecycle.signal.aborted) return;
      restoreChoices(ballot);
      pending = null;
      unlocked = null;
      submitted = true;
      submissionMessage.textContent = 'Thank you. Your naming ballot has been saved for our team.';
      submissionMessage.hidden = false;
      try { sessionStorage.removeItem(storageKey); } catch {}
    } catch {
      if (lifecycle.signal.aborted) return;
      const unlock = reason && (retry || unlocked);
      if (unlock) unlocked = reason;
      if (unlock || (!attempted && !retry)) pending = null;
      saveDraft();
      submissionMessage.textContent = pending
        ? "We couldn't confirm your vote. Retry this same ballot to avoid counting it twice."
        : unlock ? unlockNotes[unlocked]
        : "Your ballot was not sent. Please review your choices and try again.";
      submissionMessage.hidden = false;
    } finally {
      clearTimeout(timeout);
      sending = false;
      activeRequest = null;
      if (!lifecycle.signal.aborted) setSubmissionState();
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
