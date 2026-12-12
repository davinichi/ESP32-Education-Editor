/**
 * eArm Firmware Preview 2/3: shared Web Serial session.
 * Inputs, outputs and application logic remain independent.
 */
const {getTransport} = require('./transport');
const sessions = new WeakMap();
const MODEL = 'SYS:BOARD_MODEL:SIYEENOVE_EARM_E1R0000';
const LIMITS_BY_VERSION = {
    'SYS:VERSION:1.0.0-c3.earm.preview.2': {A: [80, 100], B: [110, 130], C: [50, 70], D: [85, 95]},
    'SYS:VERSION:1.0.0-c3.earm.preview.3': {A: [5, 175], B: [35, 155], C: [5, 175], D: [0, 100]}
};
const validAxis = axis => axis === 'A' || axis === 'B' || axis === 'C' || axis === 'D';
const validSide = side => side === 'L' || side === 'R';
const fail = reason => {
    throw new Error(reason);
};

class EArmSession {
    constructor (runtime, transport = getTransport(runtime)) {
        this.transport = transport;
        this.queue = Promise.resolve();
        this.epoch = 0;
        this.verifiedWriter = null;
        this.verifiedLimits = null;
        this.invalidWriter = null;
        this.armUsed = false;
        this.buzzerUsed = false;
        this.results = {arm: 'NOT_CONNECTED', joy: 'NOT_CONNECTED', buzzer: 'NOT_CONNECTED'};
        transport.addListener(line => {
            if (line === 'SYS:DISCONNECTED' || line === 'SYS:START') {
                this.epoch++;
                this.verifiedWriter = null;
                this.verifiedLimits = null;
                this.invalidWriter = null;
                this.armUsed = false;
                this.buzzerUsed = false;
                const result = line === 'SYS:START' ? 'DEVICE_RESET' : 'NOT_CONNECTED';
                for (const group of Object.keys(this.results)) this.results[group] = result;
            }
        });
        if (typeof runtime.on === 'function') runtime.on('PROJECT_STOP_ALL', () => this.stopProject());
    }

    // Queue all eArm requests, checking the writer and generation before every send.
    // Do not send queued motion after a project stop, reset or reconnect.
    run (group, action, fallback) {
        const writer = this.transport.writer;
        const epoch = this.epoch;
        const check = () => {
            if (epoch !== this.epoch) fail('CANCELLED');
            if (!writer || !this.transport.connected || this.transport.writer !== writer) fail('NOT_CONNECTED');
            if (this.invalidWriter === writer) fail('RECONNECT_REQUIRED');
        };
        const request = async (command, matches) => {
            check();
            let response;
            try {
                response = await this.transport.request(command, matches, 1500);
            } catch (error) {
                // Firmware has no request IDs. After a timeout do not risk matching a late reply.
                if (error.message === 'TIMEOUT' && this.transport.writer === writer) {
                    this.invalidWriter = writer;
                    this.verifiedWriter = null;
                    this.verifiedLimits = null;
                }
                throw error;
            }
            check();
            return response;
        };
        const task = async () => {
            try {
                check();
                if (this.verifiedWriter !== writer) {
                    const model = await request('SYS:BOARD_MODEL', line => line.startsWith('SYS:BOARD_MODEL:'));
                    if (model !== MODEL) fail('UNSUPPORTED_BOARD');
                    const version = await request('SYS:VERSION', line => line.startsWith('SYS:VERSION:'));
                    if (!Object.prototype.hasOwnProperty.call(LIMITS_BY_VERSION, version)) {
                        fail('UNSUPPORTED_FIRMWARE');
                    }
                    this.verifiedLimits = LIMITS_BY_VERSION[version];
                    this.verifiedWriter = writer;
                }
                const value = await action(request);
                check();
                this.results[group] = 'OK';
                return value;
            } catch (error) {
                // Don't overwrite fresh session results with a reply from an old connection.
                if (epoch === this.epoch && this.transport.writer === writer) this.results[group] = error.message;
                return fallback;
            }
        };
        const result = this.queue.then(task);
        this.queue = result.catch(() => {});
        return result;
    }

    // The red stop button cancels pending commands and requests a hold, not a release.
    // A physical power switch is still required for an emergency or cable loss.
    stopProject () {
        this.epoch++;
        if (!this.transport.connected || this.verifiedWriter !== this.transport.writer) return;
        if (this.armUsed) this.armCommand('ARM:STOP', 'ARM:STOP:OK');
        if (this.buzzerUsed) this.buzzerOff();
    }

    async expect (request, command, expected, errorPrefix, prefix = false) {
        const line = await request(command, value =>
            (prefix ? value.startsWith(expected) : value === expected) || value.startsWith(errorPrefix));
        if (line.startsWith(errorPrefix)) fail(line);
        return line;
    }

    armCommand (command, expected, prefix = false) {
        return this.run('arm', async request => {
            this.armUsed = true;
            await this.expect(request, command, expected, 'ARM:ERROR:', prefix);
        });
    }

    setAngle (axis, input) {
        const angle = Math.round(Number(input));
        if (!validAxis(axis) || !Number.isFinite(angle)) {
            this.results.arm = 'INVALID_ARGUMENT';
            return Promise.resolve();
        }
        return this.run('arm', async request => {
            const [min, max] = this.verifiedLimits[axis];
            if (angle < min || angle > max) fail('PREVIEW_RANGE');
            this.armUsed = true;
            await this.expect(request, `ARM:SET:${axis},${angle}`, `ARM:SET:OK:${axis}:`, 'ARM:ERROR:', true);
        });
    }

    release (axis) {
        if (!validAxis(axis)) {
            this.results.arm = 'INVALID_AXIS';
            return Promise.resolve();
        }
        return this.armCommand(`ARM:RELEASE:${axis}`, `ARM:RELEASE:OK:${axis}`);
    }

    armValue (axis, key, fallback) {
        return this.run('arm', async request => {
            if (!validAxis(axis)) fail('INVALID_AXIS');
            const states = {};
            // ARM:STATUS emits A, B, C, D in order. Consume the whole response,
            // not only the selected axis, to avoid matching the next query to an old reply.
            const response = await request('ARM:STATUS', line => {
                const match = /^ARM:STATUS:([A-D]):(-?\d+):(-?\d+):(ATTACHED|RELEASED)$/.exec(line);
                if (match) {
                    states[match[1]] = {
                        commanded: Number(match[2]), target: Number(match[3]), attached: match[4] === 'ATTACHED'
                    };
                    return match[1] === 'D';
                }
                return line.startsWith('ARM:ERROR:');
            });
            if (response.startsWith('ARM:ERROR:')) fail(response);
            if (Object.keys(states).length !== 4) fail('INVALID_ARM_STATUS');
            return states[axis][key];
        }, fallback);
    }

    async readJoy (request) {
        const line = await request('JOY:READ', value => value.startsWith('JOY:DATA:'));
        const match = /^JOY:DATA:(\d+):(\d+):(\d+):(\d+):([01]):([01])$/.exec(line);
        if (!match) fail('INVALID_JOYSTICK_DATA');
        const values = match.slice(1).map(Number);
        if (values.slice(0, 4).some(value => value > 4095)) fail('INVALID_JOYSTICK_DATA');
        return values;
    }

    joyAxis (side, direction) {
        return this.run('joy', async request => {
            if (!validSide(side) || (direction !== 'X' && direction !== 'Y')) fail('INVALID_ARGUMENT');
            const values = await this.readJoy(request);
            return values[(side === 'R' ? 2 : 0) + (direction === 'Y' ? 1 : 0)];
        }, -1);
    }

    joyButton (side) {
        return this.run('joy', async request => {
            if (!validSide(side)) fail('INVALID_ARGUMENT');
            const values = await this.readJoy(request);
            return values[side === 'L' ? 4 : 5] === 1;
        }, false);
    }

    beep (input) {
        const ms = Math.round(Number(input));
        if (!Number.isFinite(ms) || ms < 20 || ms > 1000) {
            this.results.buzzer = 'BUZZER_RANGE';
            return Promise.resolve();
        }
        return this.run('buzzer', async request => {
            this.buzzerUsed = true;
            await this.expect(request, `BUZZER:BEEP:${ms}`, 'BUZZER:BEEP:OK', 'BUZZER:ERROR:');
        });
    }

    buzzerOff () {
        return this.run('buzzer', request =>
            this.expect(request, 'BUZZER:OFF', 'BUZZER:OFF:OK', 'BUZZER:ERROR:'));
    }
}

const getEArmSession = runtime => {
    if (!sessions.has(runtime)) sessions.set(runtime, new EArmSession(runtime));
    return sessions.get(runtime);
};

module.exports = {getEArmSession, EArmSession};
