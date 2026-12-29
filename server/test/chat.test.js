import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { existsSync } from 'node:fs';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import { io } from 'socket.io-client';

const PORT = 3457;
const URL = `http://localhost:${PORT}`;
let mongo, alice, bob, eve;

const signup = async (name) => {
    const res = await fetch(`${URL}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `${name}@test.dev`, password: 'pw' }),
    });
    assert.equal(res.status, 201);
    return { id: (await res.json()).user.id, cookie: res.headers.get('set-cookie').split(';')[0] };
};

const open = (headers, query) =>
    io(URL, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: headers, query });

const connect = async (user) => {
    const socket = open({ cookie: user.cookie });
    const [online] = await once(socket, 'onlineUsers');
    return { socket, online };
};

const history = async (user, contact, query = '') => {
    const res = await fetch(`${URL}/api/messages/${contact.id}${query}`, { headers: { cookie: user.cookie } });
    return { status: res.status, body: res.ok ? await res.json() : null };
};

before(async () => {
    mongo = await MongoMemoryServer.create();
    Object.assign(process.env, { PORT, JWT_KEY: 'test', DATABASE_URL: mongo.getUri('commune') });
    await import('../index.js');
    await mongoose.connection.asPromise();
    [alice, bob, eve] = await Promise.all(['alice', 'bob', 'eve'].map(signup));
});

after(async () => {
    await mongoose.disconnect();
    await mongo.stop();
});

test('handshake needs a valid cookie and an allowed origin', async () => {
    for (const headers of [{}, { cookie: 'jwt=nope' }, { cookie: alice.cookie, origin: 'https://evil.test' }]) {
        const socket = open(headers, { userId: alice.id });
        await once(socket, 'connect_error');
        assert.equal(socket.connected, false);
        socket.close();
    }
});

test('login lasts 3 days, search hides passwords, and removing a photo keeps the login working', async () => {
    const { iat, exp } = jwt.decode(alice.cookie.slice('jwt='.length));
    assert.equal(exp - iat, 3 * 24 * 60 * 60);

    const post = (path, body, cookie = '') =>
        fetch(`${URL}/api${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', cookie },
            body: JSON.stringify(body),
        });
    const { contacts } = await (await post('/contacts/search', { searchTerm: 'bob' }, alice.cookie)).json();
    assert.equal(contacts[0].email, 'bob@test.dev');
    assert.equal(contacts[0].password, undefined);

    const form = new FormData();
    form.append('profile-image', new Blob(['x']), 'test.png');
    const upload = await fetch(`${URL}/api/auth/add-profile-image`, {
        method: 'POST',
        headers: { cookie: alice.cookie },
        body: form,
    });
    const { image } = await upload.json();
    assert.ok(existsSync(image));
    const removed = await fetch(`${URL}/api/auth/remove-profile-image`, {
        method: 'DELETE',
        headers: { cookie: alice.cookie },
    });
    assert.equal(removed.status, 200);
    assert.equal(existsSync(image), false);

    const login = await post('/auth/login', { email: 'alice@test.dev', password: 'pw' });
    assert.equal(login.status, 200);
    assert.match(login.headers.get('set-cookie'), /HttpOnly/);
});

test('messages, typing, receipts and presence', async () => {
    const a = await connect(alice);
    const a2 = await connect(alice);
    const e = await connect(eve);
    const cameOnline = once(a.socket, 'presence');
    const b = await connect(bob);
    assert.deepEqual((await cameOnline)[0], { userId: bob.id, online: true });
    assert.ok(b.online.includes(alice.id));

    const leaked = [];
    e.socket.onAny((event) => event !== 'presence' && leaked.push(event));
    e.socket.emit('joinChat', alice.id);

    b.socket.emit('joinChat', alice.id);
    await b.socket.timeout(2000).emitWithAck('sendMessage', {}); // joinChat was handled before this reply
    const typing = once(b.socket, 'typing');
    a.socket.emit('typing', bob.id);
    assert.deepEqual((await typing)[0], { from: alice.id });

    const received = [];
    b.socket.on('recieveMessage', (m) => received.push(m));
    const otherTab = once(a2.socket, 'recieveMessage');
    // A forged sender is ignored.
    const sent = await a.socket.emitWithAck('sendMessage', { sender: eve.id, recipient: bob.id, content: 'hi' });
    assert.equal(sent.message.sender._id, alice.id);
    await otherTab;

    const read = once(a.socket, 'messagesRead');
    b.socket.emit('markRead', alice.id);
    assert.equal((await read)[0].by, bob.id);
    assert.equal(received.length, 1);
    assert.ok((await history(alice, bob)).body.messages[0].readAt);

    for (const bad of [null, {}, { recipient: bob.id, content: ' ' }, { recipient: 'x', content: 'hi' }]) {
        assert.ok((await a.socket.emitWithAck('sendMessage', bad)).error);
    }
    assert.deepEqual(leaked, []);

    // Closing one of two tabs keeps Alice online.
    const offline = [];
    b.socket.on('presence', (p) => offline.push(p));
    a2.socket.close();
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(offline, []);
    const wentOffline = once(b.socket, 'presence');
    a.socket.close();
    assert.deepEqual((await wentOffline)[0], { userId: alice.id, online: false });
    b.socket.close();
    e.socket.close();
});

test('history pages newest first without gaps, and only for its participants', async () => {
    const { socket } = await connect(eve);
    for (let i = 0; i < 70; i++) {
        await socket.emitWithAck('sendMessage', { recipient: bob.id, content: `m${i}` });
    }
    socket.close();

    const first = (await history(bob, eve)).body;
    assert.equal(first.messages.length, 30);
    assert.equal(first.messages.at(-1).content, 'm69');
    assert.equal(first.hasMore, true);
    const second = (await history(bob, eve, `?limit=500&before=${first.messages[0]._id}`)).body;
    assert.deepEqual(
        [...second.messages, ...first.messages].map((m) => m.content),
        Array.from({ length: 70 }, (_, i) => `m${i}`)
    );
    assert.equal(second.hasMore, false);

    assert.deepEqual((await history(alice, eve)).body.messages, []);
    assert.equal((await history(bob, { id: 'nope' })).status, 400);
    assert.equal((await fetch(`${URL}/api/messages/${bob.id}`)).status, 401);
});
