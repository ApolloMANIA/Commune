import { Server as SocketIOServer } from "socket.io";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Message from "./models/message.model.js";
import User from "./models/user.model.js";

const isId = mongoose.isObjectIdOrHexString;
const userRoom = (userId) => `user:${userId}`;
const chatRoom = (a, b) => `chat:${[a, b].sort().join(":")}`;

const setupSocket = (server) => {
    const allowedOrigins = [
        process.env.ORIGIN,
        process.env.FRONTEND_URL,
        ...(process.env.ORIGINS || '').split(','),
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'https://commune-web.onrender.com',
    ]
        .map((origin) => origin?.trim())
        .filter(Boolean);

    const io = new SocketIOServer(server, {
        cors: {
            origin: allowedOrigins,
            methods: ['GET', 'POST'],
            credentials: true,
            transports: ['websocket', 'polling'],
        },
    });

    io.engine.use(cookieParser());

    io.use((socket, next) => {
        // CORS does not cover WebSocket upgrades, so check the origin here too.
        const { origin } = socket.handshake.headers;
        if (origin && !allowedOrigins.includes(origin)) {
            return next(new Error('Origin not allowed'));
        }
        try {
            socket.userId = jwt.verify(socket.request.cookies?.jwt, process.env.JWT_KEY).userId;
            next();
        } catch {
            next(new Error('Unauthorized'));
        }
    });

    const sendMessage = async (socket, payload, ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        try {
            const { recipient, content } = payload ?? {};
            if (!isId(recipient) || typeof content !== 'string' || !content.trim()) {
                return reply({ error: 'Invalid message' });
            }
            if (!(await User.exists({ _id: recipient }))) {
                return reply({ error: 'Recipient not found' });
            }

            const message = await Message.create({
                sender: socket.userId,
                recipient,
                content,
                messageType: 'text',
            });
            await message.populate('sender recipient', 'email firstname lastname image color');

            // User rooms reach people who don't have this chat open. Socket.IO sends once per socket.
            socket
                .to([chatRoom(socket.userId, recipient), userRoom(recipient), userRoom(socket.userId)])
                .emit('recieveMessage', message);
            reply({ message });
        } catch (error) {
            console.error('sendMessage failed:', error.message);
            reply({ error: 'Message could not be sent' });
        }
    };

    const markRead = async (socket, contactId) => {
        if (!isId(contactId)) return;
        try {
            const readAt = new Date();
            const { modifiedCount } = await Message.updateMany(
                { sender: contactId, recipient: socket.userId, readAt: null },
                { readAt }
            );
            if (modifiedCount) {
                io.to(userRoom(contactId)).emit('messagesRead', { by: socket.userId, readAt });
            }
        } catch (error) {
            console.error('markRead failed:', error.message);
        }
    };

    io.on('connection', (socket) => {
        const { userId } = socket;
        socket.join(userRoom(userId));

        // shortcut: presence goes to every user and lives in this process; scope it to contacts
        // and add the Socket.IO Redis adapter before running more than one server.
        socket.emit('onlineUsers', [...new Set([...io.sockets.sockets.values()].map((s) => s.userId))]);
        socket.broadcast.emit('presence', { userId, online: true });

        // Rooms are built from the verified userId, so nobody can join someone else's chat.
        socket.on('joinChat', (contactId) => {
            if (isId(contactId)) socket.join(chatRoom(userId, contactId));
        });
        socket.on('leaveChat', (contactId) => {
            if (isId(contactId)) socket.leave(chatRoom(userId, contactId));
        });
        socket.on('typing', (contactId) => {
            if (isId(contactId)) socket.to(chatRoom(userId, contactId)).emit('typing', { from: userId });
        });
        socket.on('sendMessage', (payload, ack) => sendMessage(socket, payload, ack));
        socket.on('markRead', (contactId) => markRead(socket, contactId));
        socket.on('disconnect', () => {
            const stillOnline = io.sockets.adapter.rooms.has(userRoom(userId));
            if (!stillOnline) io.emit('presence', { userId, online: false });
        });
    });
};

export default setupSocket;
