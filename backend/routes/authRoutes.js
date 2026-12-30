const router = require('express').Router();
const auth = require('../controllers/authController');
const { protect, ownerOnly } = require('../middleware/authMiddleware');

router.post('/register', auth.register);
const access = require('../controllers/accountAccess');
router.post('/login', access.throttle, auth.login);
router.post('/recover', access.throttle, access.recover);
router.post('/me/recovery-code', protect, access.throttle, access.issue);
router.put('/me/password', protect, access.throttle, access.change);
router.put('/me/owner-phone', protect, ownerOnly, access.throttle, access.ownerPhone);
router.post('/me/close-request', protect, access.throttle, access.requestClosure);
const snapshots=require('../services/snapshots');
router.get('/me/snapshots',protect,ownerOnly,snapshots.status);
router.put('/me/snapshots',protect,ownerOnly,snapshots.update);
router.get('/me', protect, auth.me);
router.get('/me/balance', protect, require('./customerBalance'));
router.post('/me/instagram-followed', protect, auth.markInstagramFollowed);
router.get('/customers', protect, ownerOnly, auth.listCustomers);
router.post('/customers', protect, ownerOnly, auth.createCustomer);
router.put('/customers/:id', protect, ownerOnly, auth.updateCustomer);
router.put('/customers/:id/status', protect, ownerOnly, auth.setCustomerStatus);
router.delete('/customers/:id', protect, ownerOnly, auth.deleteCustomer);

module.exports = router;
