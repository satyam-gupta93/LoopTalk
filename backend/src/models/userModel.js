import mongoose, { Schema } from "mongoose";

const userSchema = new Schema({
    name : {type:String,required:true,trim:true},
    username : {type:String,required:true,unique:true,trim:true},
    // Required at sign-up (enforced in the register controller). The partial
    // unique index only applies to documents that actually have an email,
    // so legacy users created before email existed keep working.
    email : {
        type:String,
        unique:true,
        trim:true,
        lowercase:true,
        partialFilterExpression: { email: { $type: "string" } }
    },
    emailVerified : {type:Boolean,default:false},
    password:{type:String,required:true}
})

const User = mongoose.model("User",userSchema);

export {User};