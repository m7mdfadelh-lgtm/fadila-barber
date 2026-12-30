const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, trim: true, lowercase: true },
  password: { type: String, required: true, minlength: 6 },
  sessionVersion: {type:Number, default:0},
  recoveryHash: {type:String, select:false},
  recoveryExpires: {type:Date, select:false},
  role: { type: String, enum: ['owner', 'customer'], required: true, index: true },
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, match: /^05\d{8}$/ },
  // Existing customers can share a historical number. Reserve new/changed numbers atomically.
  reservedPhone: { type: String, unique: true, sparse: true },
  active: { type: Boolean, default: true },
  birthDate: String,
  stampDays: {type:[String],default:undefined},
  stamps: {type:Number,default:0,min:0},
  advanceSent:String, birthdaySent:String, plainWishYear:Number,
  rewards:[{
    kind:{type:String,enum:['birthday','loyalty']}, year:Number, percent:Number, expires:String,
    service:String, serviceName:String, booking:mongoose.Schema.Types.ObjectId,
    usedAt:Date, issuedAt:{type:Date,default:Date.now}, text:String, reminded:Boolean
  }],
  instagramFollowedAt: { type: Date, default: null },
  ownerNotes: { type: String, maxlength: [500, 'الملاحظات محدودة بـ500 حرف'], default: '' }
}, { timestamps: true, optimisticConcurrency: true });

userSchema.pre('save', async function hashPassword(next) {
  if (this.role === 'customer' && this.isModified('phone')) this.reservedPhone = this.phone;
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

userSchema.methods.comparePassword = function comparePassword(password) {
  return bcrypt.compare(password, this.password);
};

userSchema.methods.toSafeObject = function toSafeObject() {
  return { birthDate: this.birthDate, id: this._id, username: this.username, role: this.role, name: this.name, phone: this.phone, active: this.active, instagramFollowed: Boolean(this.instagramFollowedAt) };
};

module.exports = mongoose.model('User', userSchema);
