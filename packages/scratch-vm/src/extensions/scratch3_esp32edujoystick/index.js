/** eArm Preview 2/3 - ESP32 Joystick. */
const ArgumentType = require('../../extension-support/argument-type');
const BlockType = require('../../extension-support/block-type');
const formatMessage = require('format-message');
const {getEArmSession} = require('../esp32education_shared/earm');

class Scratch3ESP32JoystickBlocks {
    constructor (runtime) {
        this.session = getEArmSession(runtime);
    }

    getInfo () {
        return {
            id: 'esp32edujoystick',
            name: formatMessage({
                id: 'esp32edujoystick.name',
                default: 'ESP32 Joystick',
                description: 'eArm Education block'
            }),
            color1: '#0F9F9A',
            color2: '#087D79',
            color3: '#06645F',
            blocks: [
                {
                    opcode: 'axis',
                    blockType: BlockType.REPORTER,
                    text: formatMessage({
                        id: 'esp32edujoystick.axis',
                        default: '[SIDE] joystick [DIRECTION] axis (0-4095)',
                        description: 'eArm Education block'
                    }),
                    arguments: {
                        SIDE: {type: ArgumentType.STRING, menu: 'sides', defaultValue: 'L'},
                        DIRECTION: {type: ArgumentType.STRING, menu: 'directions', defaultValue: 'X'}
                    }
                },
                {
                    opcode: 'button',
                    blockType: BlockType.BOOLEAN,
                    text: formatMessage({
                        id: 'esp32edujoystick.button',
                        default: '[SIDE] joystick button pressed?',
                        description: 'eArm Education block'
                    }),
                    arguments: {
                        SIDE: {type: ArgumentType.STRING, menu: 'sides', defaultValue: 'L'}
                    }
                },
                {
                    opcode: 'result',
                    blockType: BlockType.REPORTER,
                    text: formatMessage({
                        id: 'esp32edujoystick.result',
                        default: 'joystick last result',
                        description: 'eArm Education block'
                    })
                }
            ],
            menus: {
                sides: {
                    acceptReporters: false,
                    items: [
                        {
                            text: formatMessage({
                                id: 'esp32edujoystick.menu.sides.L',
                                default: 'left',
                                description: 'eArm Education block'
                            }),
                            value: 'L'
                        },
                        {
                            text: formatMessage({
                                id: 'esp32edujoystick.menu.sides.R',
                                default: 'right',
                                description: 'eArm Education block'
                            }),
                            value: 'R'
                        }
                    ]
                },
                directions: {
                    acceptReporters: false,
                    items: [
                        {
                            text: formatMessage({
                                id: 'esp32edujoystick.menu.directions.X',
                                default: 'X',
                                description: 'eArm Education block'
                            }),
                            value: 'X'
                        },
                        {
                            text: formatMessage({
                                id: 'esp32edujoystick.menu.directions.Y',
                                default: 'Y',
                                description: 'eArm Education block'
                            }),
                            value: 'Y'
                        }
                    ]
                }
            }
        };
    }

    axis (args) {
        return this.session.joyAxis(args.SIDE, args.DIRECTION);
    }
    button (args) {
        return this.session.joyButton(args.SIDE);
    }
    result () {
        return this.session.results.joy;
    }
}

module.exports = Scratch3ESP32JoystickBlocks;
