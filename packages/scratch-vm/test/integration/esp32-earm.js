const test = require('tap').test;
const EventEmitter = require('events');
const {EArmSession} = require('../../src/extensions/esp32education_shared/earm');

const setup = (model = 'SIYEENOVE_EARM_E1R0000', version = '1.0.0-c3.earm.preview.2') => {
    const runtime = new EventEmitter();
    const calls = [];
    const listeners = new Set();
    const transport = {
        connected: true,
        writer: {},
        addListener: fn => {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
        request: async (cmd, matches) => {
            calls.push(cmd);
            const replies = {
                'SYS:BOARD_MODEL': ['SYS:BOARD_MODEL:' + model],
                'SYS:VERSION': ['SYS:VERSION:' + version],
                'ARM:ENABLE': ['ARM:ENABLE:OK'],
                'ARM:SET:A,90': ['ARM:SET:OK:A:90:90:ATTACHED'],
                'ARM:STOP': ['ARM:STOP:OK'],
                'ARM:DISABLE': ['ARM:DISABLE:OK'],
                'ARM:RELEASE:A': ['ARM:RELEASE:OK:A'],
                'ARM:RELEASE:ALL': ['ARM:RELEASE:OK:ALL'],
                'ARM:STATUS': ['ARM:ENABLED:1', 'ARM:FAULT:0', 'ARM:STATUS:A:90:92:ATTACHED',
                    'ARM:STATUS:B:-1:-1:RELEASED', 'ARM:STATUS:C:-1:-1:RELEASED', 'ARM:STATUS:D:-1:-1:RELEASED'],
                'JOY:READ': ['JOY:DATA:1234:2048:3000:4095:1:0'],
                'BUZZER:BEEP:500': ['BUZZER:BEEP:OK'],
                'BUZZER:OFF': ['BUZZER:OFF:OK']
            }[cmd] || [];
            const boundary = /^ARM:SET:([A-D]),(\d+)$/.exec(cmd);
            const limits = {A: [5, 175], B: [35, 155], C: [5, 175], D: [0, 100]};
            if (version === '1.0.0-c3.earm.preview.3' && boundary &&
                limits[boundary[1]].includes(Number(boundary[2]))) {
                const reply = `ARM:SET:OK:${boundary[1]}:${boundary[2]}:${boundary[2]}:ATTACHED`;
                if (matches(reply)) return reply;
            }
            for (const reply of replies) if (matches(reply)) return reply;
            throw new Error('TIMEOUT');
        }
    };
    const session = new EArmSession(runtime, transport);
    return {runtime, transport, calls, session, listeners};
};

test('eArm verifies identity, independently controls outputs and reads inputs', async t => {
    const {session, calls} = setup();
    await session.armCommand('ARM:ENABLE', 'ARM:ENABLE:OK');
    await session.setAngle('A', 90);
    t.same(calls, ['SYS:BOARD_MODEL', 'SYS:VERSION', 'ARM:ENABLE', 'ARM:SET:A,90']);
    t.equal(await session.armValue('A', 'commanded', -1), 90);
    t.equal(await session.armValue('A', 'target', -1), 92);
    t.equal(await session.armValue('D', 'attached', false), false);
    t.equal(await session.joyAxis('L', 'X'), 1234);
    t.equal(await session.joyAxis('R', 'Y'), 4095);
    t.equal(await session.joyButton('L'), true);
    t.equal(await session.joyButton('R'), false);
    t.equal(calls.filter(command => command.startsWith('ARM:SET:')).length, 1);
    await session.beep(500);
    await session.buzzerOff();
    await session.release('A');
    await session.armCommand('ARM:RELEASE:ALL', 'ARM:RELEASE:OK:ALL');
    await session.armCommand('ARM:DISABLE', 'ARM:DISABLE:OK');
    t.equal(session.results.arm, 'OK');
    t.equal(session.results.buzzer, 'OK');
    const count = calls.length;
    await session.setAngle('A', 101);
    t.equal(session.results.arm, 'PREVIEW_RANGE');
    await session.beep(1001);
    t.equal(session.results.buzzer, 'BUZZER_RANGE');
    t.equal(calls.length, count);
});

test('reject non-eArm and wrong firmware without actuator commands', async t => {
    const first = setup('OTHER');
    await first.session.setAngle('A', 90);
    t.same(first.calls, ['SYS:BOARD_MODEL']);
    t.equal(first.session.results.arm, 'UNSUPPORTED_BOARD');
    const second = setup('SIYEENOVE_EARM_E1R0000', '1.0.0');
    await second.session.beep(500);
    t.same(second.calls, ['SYS:BOARD_MODEL', 'SYS:VERSION']);
    t.equal(second.session.results.buzzer, 'UNSUPPORTED_FIRMWARE');
});

test('stop cancels queued motion and requests a hold, never an automatic release', async t => {
    const {session, runtime, calls} = setup();
    await session.armCommand('ARM:ENABLE', 'ARM:ENABLE:OK');
    await session.beep(500);
    const queued = session.setAngle('A', 90);
    runtime.emit('PROJECT_STOP_ALL');
    await queued;
    await session.queue;
    t.notOk(calls.includes('ARM:SET:A,90'));
    t.ok(calls.includes('ARM:STOP'));
    t.ok(calls.includes('BUZZER:OFF'));
    t.notOk(calls.includes('ARM:DISABLE'));
});

test('timeout quarantines current connection until reconnect', async t => {
    const {session, transport, calls, listeners} = setup();
    await session.setAngle('A', 92); // mock has no response
    t.equal(session.results.arm, 'TIMEOUT');
    const count = calls.length;
    t.equal(await session.joyAxis('L', 'X'), -1);
    t.equal(session.results.joy, 'RECONNECT_REQUIRED');
    t.equal(calls.length, count);
    transport.connected = false;
    for (const listener of listeners) listener('SYS:DISCONNECTED');
    transport.writer = {};
    transport.connected = true;
    t.equal(await session.joyAxis('L', 'X'), 1234);
});

test('Preview 3 calibrated boundaries and Preview 2 compatibility', async t => {
    const {session, calls} = setup('SIYEENOVE_EARM_E1R0000', '1.0.0-c3.earm.preview.3');
    const limits = {A: [5, 175], B: [35, 155], C: [5, 175], D: [0, 100]};
    for (const axis of Object.keys(limits)) {
        const [min, max] = limits[axis];
        await session.setAngle(axis, min);
        t.equal(session.results.arm, 'OK');
        await session.setAngle(axis, max);
        t.equal(session.results.arm, 'OK');
        const count = calls.length;
        await session.setAngle(axis, min - 1);
        t.equal(session.results.arm, 'PREVIEW_RANGE');
        await session.setAngle(axis, max + 1);
        t.equal(session.results.arm, 'PREVIEW_RANGE');
        t.equal(calls.length, count);
    }
    t.ok(calls.includes('ARM:SET:D,0'));
    const old = setup();
    await old.session.setAngle('D', 0);
    t.equal(old.session.results.arm, 'PREVIEW_RANGE');
    t.same(old.calls, ['SYS:BOARD_MODEL', 'SYS:VERSION']);
});
test('reconnect never reuses wider limits for Preview 2', async t => {
    const modern = setup('SIYEENOVE_EARM_E1R0000', '1.0.0-c3.earm.preview.3');
    await modern.session.setAngle('D', 0);
    t.equal(modern.session.results.arm, 'OK');
    const old = setup();
    for (const listener of modern.listeners) listener('SYS:DISCONNECTED');
    modern.transport.writer = {};
    modern.transport.request = old.transport.request;
    await modern.session.setAngle('D', 0);
    t.equal(modern.session.results.arm, 'PREVIEW_RANGE');
    t.same(old.calls, ['SYS:BOARD_MODEL', 'SYS:VERSION']);
});
