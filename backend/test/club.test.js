const test = require('node:test');
const assert = require('node:assert/strict');
const club = require('../services/club');

test('campaigns require activation and default to a free eleventh haircut', () => {
  const c = new club.Config();
  const customer = { stamps: 10, rewards: [] };
  assert.equal(c.birthday, false);
  assert.equal(club.award(customer,c), 0);
  assert.equal(customer.stamps,10);
  c.loyalty = true;
  assert.equal(club.award(customer,c),1);
  assert.equal(customer.stamps,0);
  assert.equal(club.quote(customer.rewards,80),0);
  assert.equal(club.award(customer,c),0);
});
test('birthday is a past calendar date, including leap day', () => {
  assert.ok(club.validBirth('2000-02-29'));
  for (const date of ['2001-02-29','1990-04-31','3000-01-01',null,'']) assert.equal(club.validBirth(date),false);
  assert.equal(club.anniversary('2000-02-29',2027),'2027-02-28');
  assert.equal(club.anniversary('2000-02-29',2028),'2028-02-29');
});
test('seven calendar days include the birthday and cross year boundaries', () => {
  const c = new club.Config();
  const r = {expires:club.shift('2026-12-29',c.days-1),percent:c.percent};
  assert.equal(club.state(r,'2027-01-04'),'available');
  assert.equal(club.state(r,'2027-01-05'),'expired');
  assert.equal(club.quote([r],100),70);
  assert.equal(club.quote([r],49.99),34.99);
  assert.match(club.formatGreeting({name:'אחמד פדילה'},c),/אחמד![\s\S]*30%[\s\S]*7 ימים/);
});
test('reservations and redemption take precedence over selection', () => {
  const r={service:'cut',expires:'2026-12-20'};
  assert.equal(club.state(r,'2026-12-16'),'selected');
  r.booking='booking';
  assert.equal(club.state(r,'2026-12-16'),'reserved');
  r.usedAt=new Date();
  assert.equal(club.state(r,'2026-12-22'),'used');
});
