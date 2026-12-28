// Open only messages returned for this session. Never use a URL-supplied
// conversation ID, and never mark the rest of the inbox as read on a tap.
window.NotificationInbox = (() => {
  const owner = document.body.classList.contains('owner-page');
  const get = id => document.getElementById(id);
  const list = get(owner ? 'ownerMessagesList' : 'messagesList');
  const panel = get(owner ? 'ownerMessagesPanel' : 'messagesPanel');
  let generation = 0;

  function highlight(item) {
    panel.classList.remove('hidden');
    document.body.classList.add('messages-open');
    list.querySelector('.notice-selected')?.classList.remove('notice-selected');
    const row = item && [...list.querySelectorAll('[data-notice]')].find(node => node.dataset.notice === item._id);
    if (!row) { list.scrollTop = 0; return; }
    row.classList.add('notice-selected');
    row.tabIndex = -1;
    row.focus({preventScroll: true});
    row.scrollIntoView({block: 'nearest'});
  }

  async function mark(item) {
    if (!item || item.readAt) return;
    try {
      await api('/messages/' + encodeURIComponent(item._id) + '/read', {
        method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify({read:true})
      });
      await (owner ? loadOwnerMessages() : loadMessages());
    } catch { /* A stale notification can still open the inbox. */ }
  }

  async function booking(item) {
    closeMessages();
    setBookingFormOpen(true);
    if (item?.tag?.startsWith('waitlist-') && item.url) {
      const params = new URL(item.url, location.href).searchParams;
      await applyBookingDeepLink(params);
    }
    get('bookingCard').scrollIntoView({block:'start'});
    get('bookingToggle').focus({preventScroll:true});
  }

  async function open({action, tag}) {
    const request = ++generation;
    if (owner) {
      closeOwnerNavigation();
      closeCustomerFollowupModal();
      closeOwnerConversation();
      closeOwnerMessages();
      await loadOwnerMessages();
    } else {
      closeCustomerNavigation();
      closeCustomerConversation();
      closeMessages();
      if (!get('customerMessageComposer').classList.contains('hidden')) closeCustomerMessageComposer();
      get('feedbackPrompt').classList.add('hidden');
      document.body.classList.remove('feedback-prompt-open');
      closeInstagramFollowPrompt(false);
      await loadMessages();
    }
    if (generation !== request) return;
    const item = (owner ? ownerMessages : customerMessages).find(m => tag && m.tag === tag);
    if (!owner && action === 'booking') {
      await booking(item);
      await mark(item);
      return;
    }
    if (item?.conversationId) {
      const reply = get(owner ? 'ownerConversationReply' : 'customerConversationReply');
      // An unfinished draft must not be posted to a different conversation.
      if (!reply.value.trim()) {
        const opened = owner ? await openOwnerConversation(item.conversationId, true)
          : await openCustomerConversation(item.conversationId, null, true);
        if (request !== generation) return;
        if (opened) {
          const thread = get(owner ? 'ownerConversationMessages' : 'customerConversationMessages');
          thread.scrollTop = thread.scrollHeight;
          await mark(item);
          return;
        }
      }
    }
    highlight(item);
    await mark(item);
    if (request === generation && !panel.classList.contains('hidden')) highlight(item);
  }

  async function preference() {
    const toggle = get('bookingReminderOptIn');
    if (!toggle) return;
    try {
      const url = '/push/rebooking/preference';
      const pref = await api(url, {cache:'no-store'});
      toggle.checked = pref.enabled;
      toggle.disabled = false;
      toggle.closest('label').classList.remove('hidden');
      toggle.onchange = async () => {
        toggle.disabled = true;
        try {
          await api(url, {method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:toggle.checked})});
        } catch (e) { toggle.checked = !toggle.checked; alert(e.message); }
        finally { toggle.disabled = false; }
      };
    } catch { /* Keep appointment notifications available independently. */ }
  }
  return {open, booking, preference};
})();
