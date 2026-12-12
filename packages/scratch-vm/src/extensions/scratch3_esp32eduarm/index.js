/** eArm Preview 2/3 - ESP32 Robot Arm. */
const ArgumentType = require('../../extension-support/argument-type');
const BlockType = require('../../extension-support/block-type');
const formatMessage = require('format-message');
const {getEArmSession} = require('../esp32education_shared/earm');

class Scratch3ESP32ArmBlocks {
    constructor (runtime) {
        this.session = getEArmSession(runtime);
    }

    getInfo () {
        return {
            id: 'esp32eduarm',
            name: formatMessage({
                id: 'esp32eduarm.name',
                default: 'ESP32 Robot Arm',
                description: 'eArm Education block'
            }),
            color1: '#9966CC',
            color2: '#794DA3',
            color3: '#62408B',
            blocks: [
                {
                    opcode: 'enable',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'esp32eduarm.enable',
                        default: 'enable robot arm',
                        description: 'eArm Education block'
                    })
                },
                {
                    opcode: 'disable',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'esp32eduarm.disable',
                        default: 'disable robot arm and release all servos',
                        description: 'eArm Education block'
                    })
                },
                {
                    opcode: 'setAngle',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'esp32eduarm.setAngle',
                        default: 'set servo [AXIS] to [ANGLE] degrees',
                        description: 'eArm Education block'
                    }),
                    arguments: {
                        AXIS: {type: ArgumentType.STRING, menu: 'axes', defaultValue: 'A'},
                        ANGLE: {type: ArgumentType.NUMBER, defaultValue: 90}
                    }
                },
                {
                    opcode: 'stop',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'esp32eduarm.stop',
                        default: 'stop robot arm movement and hold',
                        description: 'eArm Education block'
                    })
                },
                {
                    opcode: 'release',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'esp32eduarm.release',
                        default: 'release servo [AXIS]',
                        description: 'eArm Education block'
                    }),
                    arguments: {
                        AXIS: {type: ArgumentType.STRING, menu: 'axes', defaultValue: 'A'}
                    }
                },
                {
                    opcode: 'releaseAll',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'esp32eduarm.releaseAll',
                        default: 'release all robot arm servos',
                        description: 'eArm Education block'
                    })
                },
                {
                    opcode: 'commandedAngle',
                    blockType: BlockType.REPORTER,
                    text: formatMessage({
                        id: 'esp32eduarm.commandedAngle',
                        default: 'servo [AXIS] commanded angle',
                        description: 'eArm Education block'
                    }),
                    arguments: {
                        AXIS: {type: ArgumentType.STRING, menu: 'axes', defaultValue: 'A'}
                    }
                },
                {
                    opcode: 'targetAngle',
                    blockType: BlockType.REPORTER,
                    text: formatMessage({
                        id: 'esp32eduarm.targetAngle',
                        default: 'servo [AXIS] target angle',
                        description: 'eArm Education block'
                    }),
                    arguments: {
                        AXIS: {type: ArgumentType.STRING, menu: 'axes', defaultValue: 'A'}
                    }
                },
                {
                    opcode: 'attached',
                    blockType: BlockType.BOOLEAN,
                    text: formatMessage({
                        id: 'esp32eduarm.attached',
                        default: 'servo [AXIS] holding?',
                        description: 'eArm Education block'
                    }),
                    arguments: {
                        AXIS: {type: ArgumentType.STRING, menu: 'axes', defaultValue: 'A'}
                    }
                },
                {
                    opcode: 'result',
                    blockType: BlockType.REPORTER,
                    text: formatMessage({
                        id: 'esp32eduarm.result',
                        default: 'robot arm last result',
                        description: 'eArm Education block'
                    })
                }
            ],
            menus: {
                axes: {
                    acceptReporters: false,
                    items: [
                        {
                            text: formatMessage({
                                id: 'esp32eduarm.menu.axes.A',
                                default: 'A (base / GPIO4)',
                                description: 'eArm Education block'
                            }),
                            value: 'A'
                        },
                        {
                            text: formatMessage({
                                id: 'esp32eduarm.menu.axes.B',
                                default: 'B (upper arm / GPIO5)',
                                description: 'eArm Education block'
                            }),
                            value: 'B'
                        },
                        {
                            text: formatMessage({
                                id: 'esp32eduarm.menu.axes.C',
                                default: 'C (forearm / GPIO6)',
                                description: 'eArm Education block'
                            }),
                            value: 'C'
                        },
                        {
                            text: formatMessage({
                                id: 'esp32eduarm.menu.axes.D',
                                default: 'D (gripper / GPIO7)',
                                description: 'eArm Education block'
                            }),
                            value: 'D'
                        }
                    ]
                }
            }
        };
    }

    enable () {
        return this.session.armCommand('ARM:ENABLE', 'ARM:ENABLE:OK');
    }
    disable () {
        return this.session.armCommand('ARM:DISABLE', 'ARM:DISABLE:OK');
    }
    setAngle (args) {
        return this.session.setAngle(args.AXIS, args.ANGLE);
    }
    stop () {
        return this.session.armCommand('ARM:STOP', 'ARM:STOP:OK');
    }
    release (args) {
        return this.session.release(args.AXIS);
    }
    releaseAll () {
        return this.session.armCommand('ARM:RELEASE:ALL', 'ARM:RELEASE:OK:ALL');
    }
    commandedAngle (args) {
        return this.session.armValue(args.AXIS, 'commanded', -1);
    }
    targetAngle (args) {
        return this.session.armValue(args.AXIS, 'target', -1);
    }
    attached (args) {
        return this.session.armValue(args.AXIS, 'attached', false);
    }
    result () {
        return this.session.results.arm;
    }
}

module.exports = Scratch3ESP32ArmBlocks;
