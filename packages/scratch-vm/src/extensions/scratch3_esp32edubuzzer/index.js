/** eArm Preview 2/3 - ESP32 Buzzer. */
const ArgumentType = require('../../extension-support/argument-type');
const BlockType = require('../../extension-support/block-type');
const formatMessage = require('format-message');
const {getEArmSession} = require('../esp32education_shared/earm');

class Scratch3ESP32BuzzerBlocks {
    constructor (runtime) {
        this.session = getEArmSession(runtime);
    }

    getInfo () {
        return {
            id: 'esp32edubuzzer',
            name: formatMessage({
                id: 'esp32edubuzzer.name',
                default: 'ESP32 Buzzer',
                description: 'eArm Education block'
            }),
            color1: '#D97706',
            color2: '#B45309',
            color3: '#92400E',
            blocks: [
                {
                    opcode: 'beep',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'esp32edubuzzer.beep',
                        default: 'start buzzer for [MS] ms',
                        description: 'eArm Education block'
                    }),
                    arguments: {
                        MS: {type: ArgumentType.NUMBER, defaultValue: 500}
                    }
                },
                {
                    opcode: 'off',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'esp32edubuzzer.off',
                        default: 'stop buzzer',
                        description: 'eArm Education block'
                    })
                },
                {
                    opcode: 'result',
                    blockType: BlockType.REPORTER,
                    text: formatMessage({
                        id: 'esp32edubuzzer.result',
                        default: 'buzzer last result',
                        description: 'eArm Education block'
                    })
                }
            ]
        };
    }

    beep (args) {
        return this.session.beep(args.MS);
    }
    off () {
        return this.session.buzzerOff();
    }
    result () {
        return this.session.results.buzzer;
    }
}

module.exports = Scratch3ESP32BuzzerBlocks;
