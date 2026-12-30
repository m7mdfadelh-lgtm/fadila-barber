const mongoose = require('mongoose');

const pushSubscriptionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  endpoint: { type: String, required: true, unique: true },
  platform: {type:String,enum:['web','ios','android'],default:'web'},
  keys: {
    p256dh: { type: String, required: function(){return !this.platform||this.platform==="web"} },
    auth: { type: String, required: function(){return !this.platform||this.platform==="web"} }
  },
  userAgent: String
}, { timestamps: true });

module.exports = mongoose.model('PushSubscription', pushSubscriptionSchema);
