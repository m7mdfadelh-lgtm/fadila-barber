const {Ledger, balance} = require('../services/ledger');
const Appointment = require('../models/Appointment');
const {getJerusalemDateString} = require('../utils/timeZone');

// Later payments settle the account as a whole. Show totals since the last
// zero balance without guessing which individual visit a payment settled.
function currentCharges(entries) {
  const charges = [];
  let remaining = 0;
  for (let i = 0; i < entries.length; i++) {
    const row = entries[i];
    if (row.reversedAt) continue;
    if (row.kind === 'charge') {
      // record() appends a full sale and its receipt together. A separate,
      // fully paid haircut must not inflate an existing unpaid bill.
      const receipt = entries[i + 1];
      if (receipt?.kind === 'payment' && receipt.sale && !receipt.reversedAt &&
          row.cents === receipt.cents && +row.at === +receipt.at) {
        i++;
        continue;
      }
      remaining += row.cents;
      charges.push(row);
    } else {
      remaining -= row.cents;
      if (!remaining) charges.length = 0;
    }
  }
  return charges;
}

module.exports = async function customerBalance(req, res) {
  res.set('Cache-Control', 'private, no-store');
  if (req.user.role !== 'customer') {
    return res.status(403).json({error: 'هذه العملية متاحة للزبائن فقط'});
  }
  const customer = req.user._id;
  // Never match by phone or accept a client-supplied ledger key. Owner notes
  // can include private text, even on an entry associated with an appointment.
  const account = await Ledger.findById(String(customer))
    .select('entries.kind entries.cents entries.at entries.appointment entries.sale entries.reversedAt -_id')
    .lean();
  const balanceCents = account ? balance(account) : 0;
  if (balanceCents <= 0) return res.json({balanceCents: 0});

  const rows = currentCharges(account.entries);
  const ids = rows.map(row => row.appointment).filter(id => /^[0-9a-f]{24}$/i.test(id));
  const visits = ids.length
    ? await Appointment.find({customer, _id: {$in: ids}}).select('service date').lean()
    : [];
  const byId = new Map(visits.map(visit => [String(visit._id), visit]));
  const charges = rows.map(row => {
    const visit = byId.get(row.appointment);
    return {
      day: getJerusalemDateString(visit?.date || row.at),
      service: visit?.service || null,
      cents: row.cents
    };
  });
  const totalCents = charges.reduce((sum, charge) => sum + charge.cents, 0);
  res.json({customerId: String(customer), balanceCents, totalCents, paidCents: totalCents - balanceCents, charges});
};
