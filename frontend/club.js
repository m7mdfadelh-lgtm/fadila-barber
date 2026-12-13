const Club = (() => {
  const get = id => document.getElementById(id);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[ch]);
  const send = (path,data,method='PUT') => api('/club/'+path,{
    method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  });
  const date = value => value?.split('-').reverse().join('/') || '';
  const kind = r => r.kind==='birthday'?'هدية عيد الميلاد':'مكافأة الزيارات';
  const status = {available:'متاحة',selected:'تم اختيار الخدمة',reserved:'محجوزة',used:'مستخدمة',expired:'منتهية'};
  let member;
  function birth() {
    const panel=get('birthGate');
    panel.classList.remove('hidden');
    get('birthExit').onclick=logout;
    panel.onsubmit=async event=>{
      event.preventDefault();
      try {
        const user=await send('birth',{birthDate:get('birthInput').value},'POST');
        panel.classList.add('hidden');
        sessionUser=user;
        await showCustomer(user);
      } catch(error) { get('birthError').textContent=error.message; }
    };
  }
  async function goToClub(refresh=true) {
    closeMessages();
    if(refresh) await load(false);
    get('club').scrollIntoView({block:'start'});
  }
  function selectedIds() {
    return [...get('bookingRewards').querySelectorAll('input:checked')].map(input=>input.value);
  }
  function booking(preselect) {
    const box=get('bookingRewards');
    const service=customerServices.find(s=>s.name===get('service').value);
    box.innerHTML='';
    if (!service || !member) return;
    const matching=member.rewards.filter(r=>r.service===service._id && r.state==='selected' && r.choices.some(s=>s._id===service._id));
    if (!matching.length) return;
    box.innerHTML=matching.map(r=>`<label class="club-check"><input type="checkbox" value="${r._id}" ${r._id===preselect?'checked':''}> ${kind(r)} · ${r.percent}% ${r.expires?'حتى '+date(r.expires):''}</label>`).join('')+'<p></p>';
    function total(event) {
      const current=matching.find(r=>r._id===event?.target.value);
      if(current && event.target.checked) for(const input of box.querySelectorAll('input')) {
        if(input!==event.target && (!member.stack || matching.find(r=>r._id===input.value).kind===current.kind)) input.checked=false;
      }
      const ids=selectedIds();
      const price=matching.filter(r=>ids.includes(r._id)).reduce((v,r)=>Math.round(v*(100-r.percent))/100,service.price);
      box.querySelector('p').textContent='السعر النهائي ₪'+price.toFixed(2);
    }
    box.onchange=total;
    total();
  }
  async function load(scroll=true) {
    const panel=get('club');
    try { member=await api('/club'); }
    catch {member=null; booking();panel.classList.remove('hidden');panel.textContent='تعذر تحميل المكافآت، حدّث الصفحة للمحاولة مجدداً';return;}
    panel.classList.toggle('hidden',!member.loyalty&&!member.rewards.length);
    panel.innerHTML=member.loyalty?`<h2>بطاقة الزيارات</h2><progress max="${member.target}" value="${member.stamps}"></progress>
      <strong>${member.stamps} من ${member.target} · متبقّي ${Math.max(0,member.target-member.stamps)} للحصول على ${member.discount===100?'خدمة مجانية':'خصم '+member.discount+'%'}</strong>`:'';
    for(const r of member.rewards) {
      const card=document.createElement('article');
      card.className='club-item';
      card.innerHTML=`<h3>${kind(r)} · ${r.percent}%</h3>
        ${r.text?'<p class="club-greeting" dir="auto">'+escape(r.text)+'</p>':''}
        ${r.expires?'<p>حتى '+date(r.expires)+'</p>':''}`;
      panel.append(card);
      if(r.state==='reserved') {card.append('محجوزة · '+r.serviceName);continue;}
      card.insertAdjacentHTML('beforeend',`<label>اختر الخدمة<select><option value="">اختيار الخدمة</option>
        ${r.choices.map(s=>`<option value="${s._id}" ${r.service===s._id?'selected':''}>${escape(s.name)}</option>`).join('')}</select></label>
        <p role="status"></p><button type="button">اختيار الهدية وحجز موعد</button>`);
      const select=card.querySelector('select'),button=card.querySelector('button');
      select.onchange=()=>{
        const s=r.choices.find(s=>s._id===select.value);
        button.disabled=!s;
        const net=s && Math.round(s.price*(100-r.percent))/100;
        card.querySelector('[role=status]').textContent=s?'السعر ₪'+s.price+' · الخصم ₪'+(s.price-net).toFixed(2)+' · بعد الخصم ₪'+net.toFixed(2):'';
      };
      select.onchange();
      button.onclick=async()=>{
        button.disabled=true;
        try {
          const service=r.choices.find(s=>s._id===select.value);
          await send('choice/'+r._id,{service:service._id});
          r.service=service._id;
          r.state='selected';
          setBookingFormOpen(true);
          get('service').value=service.name;
          booking(r._id);
          get('bookingCard').scrollIntoView();
          await loadSlots();
        } catch(error) {alert(error.message);}
        finally {button.disabled=false;}
      };
    }
    booking();
    if(scroll && location.hash==='#club' && !panel.classList.contains('hidden')) await goToClub(false);
  }
  async function owner(restore = {}) {
    const panel=get('clubAdmin');
    let data;
    try { data=await api('/club'); }
    catch(error) {panel.textContent=error.message;return;}
    const {config:c,customers,services,history}=data;
    const number=(id,label,max,min=1)=>`<label>${label}<input name="${id}" type="number" required min="${min}" max="${max}" value="${c[id]}"></label>`;
    const toggle=(id,label)=>`<label class="club-check"><input type="checkbox" name="${id}" ${c[id]?'checked':''}>${label}</label>`;
    const choices=id=>`<fieldset><legend>الخدمات المشاركة</legend>${services.map(s=>`<label class="club-check"><input name="${id}" type="checkbox" value="${s._id}" ${c[id].includes(s._id)?'checked':''}>${escape(s.name)}</label>`).join('')}</fieldset>`;
    const rewards=customers.flatMap(u=>u.rewards);
    const due=customers.filter(u=>u.active && u.next).sort((a,b)=>a.next.localeCompare(b.next));
    const ready=customers.filter(u=>u.rewards.some(r=>['selected','available'].includes(r.state)));
    const near=customers.filter(u=>u.active && u.stamps>0 && u.stamps>=c.target-2);
    const names=list=>list.map(u=>escape(u.name)).join('، ') || '—';
    const section=(id,title)=>`<details name="clubSections" id="${id}"><summary>${title}</summary><div class="club-body">`;
    const end='</div></details>';
    const settingsEnd=`<button type="submit">حفظ إعدادات النادي</button>${end}`;
    panel.innerHTML=`<h2>نادي العملاء والعروض</h2>
      <form id="clubConfig" novalidate>
        ${section("clubVisits","إعدادات بطاقة الزيارات")}
        ${toggle('loyalty','تفعيل بطاقة الزيارات')}
        <div class="grid-two">${number('target','عدد الزيارات',100)}${number('discount','نسبة الخصم · 100 للمجاني',100)}</div>
        ${choices('services')}${settingsEnd}
        ${section('clubGift','إعدادات هدية عيد الميلاد')}
        ${toggle('birthday','تفعيل هدية عيد الميلاد')}
        <div class="grid-two">${number('percent','الخصم %',100)}${number('days','مدة الهدية بالأيام',365)}</div>
        ${choices('birthdayServices')}
        ${number('advance','تذكير الإدارة قبل عيد الميلاد بالأيام',60,0)}
        ${toggle('stack','السماح بدمج الهدية مع مكافأة الزيارات بالتتابع')}${settingsEnd}
        ${section('clubGreeting','نص التهنئة')}
        <label>نص التهنئة<textarea dir="auto" name="greeting" maxlength="400" rows="8" required>${escape(c.greeting)}</textarea></label>
        <small>{name} الاسم · {percent} الخصم · {days} المدة</small>${settingsEnd}
      </form>
      ${section('clubBalance','رصيد العميل وتاريخ الميلاد')}
      <label>البحث بالاسم<input id="clubSearch" type="search" autocomplete="off" placeholder="اكتب اسم العميل أو جزءًا منه" aria-controls="clubResults"></label>
      <small role="status" id="clubMatches"></small>
      <div id="clubResults"></div>
      <div id="clubDetails"></div>${end}
      ${section('clubUpcoming','أعياد الميلاد القادمة (<span id="clubDateCount"></span>)')}
        <label>الشهر<select id="clubMonth"><option value="">كل الأشهر</option>${Array.from({length:12},(_,i)=>'<option>'+(i+1)+'</option>').join('')}</select></label>
        <div id="clubDates" tabindex="0" aria-label="أعياد الميلاد القادمة"></div>
      ${end}
      ${section('clubReport','تقرير العروض')}
      <p>قريبون من إكمال البطاقة · ${names(near)}</p>
      <p>مستحقّون · ${names(ready)}</p>
      <p>مستخدمة ${rewards.filter(r=>r.usedAt).length} · منتهية ${rewards.filter(r=>r.state==='expired').length}</p>
      <strong>مجموع الخصومات ₪${history.reduce((sum,a)=>sum+a.discountAmount,0).toFixed(2)}</strong>${end}
      ${section('clubHistory','سجل الخصومات')}
      ${history.map(a=>`<p>${escape(a.customerName)} · ${escape(a.service)} · ${new Date(a.date).toLocaleDateString('ar',{timeZone:'Asia/Jerusalem'})} · ₪${a.discountAmount}</p>`).join('') || 'لا توجد خصومات'}${end}`;
    const config=get('clubConfig');
    const sections=[...panel.querySelectorAll('details')];
    function expand(current) {
      for(const item of sections) item.open=item===current;
    }
    for(const item of sections) item.querySelector('summary').onclick=event=>{
      event.preventDefault();
      expand(item.open?null:item);
      if(item.getBoundingClientRect().top<0) item.scrollIntoView({block:'nearest'});
    };
    if(restore.section) expand(get(restore.section));
    const month=get('clubMonth');
    month.onchange=()=>{
      const filtered=due.filter(u=>!month.value || Number(u.next.slice(5,7))===Number(month.value));
      get('clubDateCount').textContent=filtered.length;
      get('clubDates').scrollTop=0;
      get('clubDates').innerHTML=filtered.map(u=>{
        const phone=String(u.phone||'').replace(/\D/g,'').replace(/^0/,'972');
        const greeting=u.rewards.find(r=>r.year===Number(u.next.slice(0,4)))?.text || u.greeting;
        return `<p>${escape(u.name)} · ${date(u.next)} ${c.birthday && u.next===data.day?`<a target="_blank" rel="noopener" href="https://wa.me/${phone}?text=${encodeURIComponent(greeting)}">WhatsApp</a>`:''}</p>`;
      }).join('') || 'لا توجد أعياد ميلاد';
    };
    month.onchange();
    get('clubConfig').onsubmit=async event=>{
      event.preventDefault();
      const invalid=config.querySelector(':invalid');
      if(invalid) {
        expand(invalid.closest('details'));
        invalid.reportValidity();
        return;
      }
      const form=new FormData(event.target);
      const fields={greeting:form.get('greeting')};
      for(const k of ['loyalty','birthday','stack']) fields[k]=form.has(k);
      for(const k of ['services','birthdayServices']) fields[k]=form.getAll(k);
      for(const k of ['target','discount','percent','advance','days']) fields[k]=Number(form.get(k));
      try {await send('settings',fields);await owner({section:config.querySelector('details[open]')?.id});alert('تم حفظ الإعدادات');}catch(error){alert(error.message);}
    };
    const search=get('clubSearch'), results=get('clubResults');
    const normalize=name=>String(name||'').normalize('NFKD').replace(/[\p{M}ـ]/gu,'').toLowerCase().trim().replace(/\s+/g,' ');
    const entries=customers.map(user=>({user,key:normalize(user.name)}));
    function filterCustomers(){
      const query=normalize(search.value);
      const matches=entries.filter(entry=>entry.key.includes(query));
      get('clubMatches').textContent=matches.length?'عدد النتائج · '+matches.length:'لا يوجد عميل بهذا الاسم';
      results.innerHTML=matches.map(({user})=>`<button type="button" class="secondary" data-client="${escape(user._id)}"><span>${escape(user.name)}</span><bdi dir="ltr">${escape(user.phone)}</bdi></button>`).join('');
      results.scrollTop=0;
      results.hidden=!matches.length;
      get('clubDetails').replaceChildren();
    }
    search.oninput=filterCustomers;
    search.value=restore.query||'';
    filterCustomers();
    results.onclick=event=>{
      const button=event.target.closest('[data-client]');
      if(button) selectCustomer(button.dataset.client);
    };
    function selectCustomer(id){
      const u=customers.find(u=>u._id===id);
      if(!u) return;
      results.hidden=true;
      get('clubMatches').textContent='';

      get('clubDetails').innerHTML=`<strong>${escape(u.name)} · <bdi dir="ltr">${escape(u.phone)}</bdi></strong>
        <button class="secondary" id="clubChange">اختيار عميل آخر</button>
        <label>تاريخ الميلاد<input type="date" id="clubBirth" value="${escape(u.birthDate)}"></label>
        <label>عدد الزيارات<input id="clubStamps" type="number" min="0" max="${Math.max(c.target,u.stamps)}" value="${u.stamps}"></label>
        <button id="clubAdjust">حفظ التعديل</button>
        ${u.rewards.map(r=>`<p>${kind(r)} · ${status[r.state]} · ${escape(r.serviceName)} ${r.usedAt?new Date(r.usedAt).toLocaleDateString('ar'):''}</p>`).join('')}`;
      get('clubChange').onclick=()=>{filterCustomers();search.focus();search.select();};
      get('clubAdjust').onclick=async()=>{
        try {
          await send('customer/'+u._id,{birthDate:get('clubBirth').value,stamps:get('clubStamps').valueAsNumber});
          await owner({section:'clubBalance',query:search.value,customer:id}); alert('تم تحديث بيانات العميل');
        }catch(error){alert(error.message);}
      };
    }
    if(restore.customer) selectCustomer(restore.customer);
  }
  return {birth,load,booking,selectedIds,goToClub,owner};
})();
