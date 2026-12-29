import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema({
    sender:{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
    },
    recipient:{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: false,
    },
    messageType:{
        type: String,
        enum: ['text', 'file'],
        required: true,
    },
    content:{
        type: String,
        required: function(){
            return this.messageType === 'text';
        },
    },
    fileUrl:{
        type: String,
        required: function(){
            return this.messageType === 'file';
        },
    },
    timestamp:{
        type: Date,
        default: Date.now,
    },
    readAt:{
        type: Date,
    },
});

messageSchema.index({ sender: 1, recipient: 1, _id: -1 }); // history pages
messageSchema.index({ sender: 1, recipient: 1, readAt: 1 }); // marking unread messages as read

const Message = mongoose.model('Message', messageSchema);

export default Message;