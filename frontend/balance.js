// Read-only customer card. No balances in storage, notifications or page URLs.
window.CustomerBalance = (() => {
  const card = document.getElementById('customerBalance');
  const money = cents => (cents / 100).toLocaleString('en-US', {maximumFractionDigits: 2}) + ' ₪';
  let session, timer, pending, lastView;

  function hide() {
    card.classList.add('hidden');
    card.replaceChildren();
    lastView = null;
  }

  function render(data) {
    if (!data.balanceCents || data.customerId !== session.id) return hide();
    const view = JSON.stringify(data);
    if (view === lastView) return;
    const {charges, balanceCents, totalCents, paidCents} = data;
    const single = charges.length === 1;
    const expanded = card.querySelector('details')?.open;
    const rows = charges.map(item => {
      const day = item.day.split('-').reverse().join('/');
      return `<div class="balance-row">
        <span>${escapeHtml(item.service || 'مبلغ مسجّل')}<bdi class="balance-day" dir="ltr">${escapeHtml(day)}</bdi></span>
        ${single ? '' : '<bdi dir="ltr">' + money(item.cents) + '</bdi>'}
      </div>`;
    }).join('');
    card.innerHTML = `
      <div class="balance-heading">
        <h2 id="balanceTitle">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
            <path d="M19 8V5a2 2 0 0 0-2.6-1.9L4.5 7A2.2 2.2 0 0 0 3 9v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2H4"/>
            <path d="M21 12h-5a2.5 2.5 0 0 0 0 5h5"/><circle cx="16.5" cy="14.5" r=".55"/>
          </svg>المبلغ المستحق عليك
        </h2>
        <strong dir="ltr">${money(balanceCents)}</strong>
      </div>
      ${single ? rows : `<details ${expanded ? 'open' : ''}><summary>تفاصيل الحساب (${charges.length})</summary>${rows}</details>`}
      <div class="balance-row"><span>${single && charges[0].service ? 'سعر الخدمة' : 'المبلغ الإجمالي'}</span><bdi dir="ltr">${money(totalCents)}</bdi></div>
      <div class="balance-row"><span>المبلغ المدفوع</span><bdi dir="ltr" class="${paidCents ? 'balance-paid' : ''}">${paidCents ? '✓ ' : ''}${money(paidCents)}</bdi></div>`;
    card.classList.remove('hidden');
    lastView = view;
  }

  function pause() {
    clearTimeout(timer);
    pending?.abort();
    pending = null;
  }
  function stop() {
    pause();
    session = null;
    hide();
  }
  async function refresh() {
    pause();
    if (!session || session.token !== token()) return stop();
    if (document.hidden) return;
    const request = pending = new AbortController();
    const deadline = setTimeout(() => request.abort(), 12000);
    try {
      const response = await fetch(API_URL + '/auth/me/balance', {
        cache: 'no-store', signal: request.signal,
        headers: {Authorization: 'Bearer ' + session.token}
      });
      if (pending !== request) return;
      if (response.status === 401 || response.status === 403) return stop();
      if (!response.ok) throw new Error('Balance unavailable');
      const data = await response.json();
      if (pending !== request) return;
      if (session.token !== token()) return stop();
      render(data);
    } catch {
      // Do not keep showing an unverified debt, or block the booking flow.
      if (pending === request) hide();
    } finally {
      clearTimeout(deadline);
      if (pending === request) {
        pending = null;
        timer = setTimeout(refresh, lastView ? 15000 : 60000);
      }
    }
  }
  function start(user) {
    stop();
    if (user.role !== 'customer' || !user.id || !token()) return;
    session = {id: user.id, token: token()};
    refresh();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { pause(); hide(); }
    else if (session) refresh();
  });
  window.addEventListener('pagehide', () => { pause(); hide(); });
  window.addEventListener('pageshow', event => { if (event.persisted && session) refresh(); });
  window.addEventListener('online', () => { if (session) refresh(); });
  window.addEventListener('storage', event => {
    if (event.key === 'token' || event.key === null) stop();
  });
  return {start, refresh, stop};
})();
