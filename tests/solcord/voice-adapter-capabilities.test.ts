import {describe, expect, test} from "bun:test";

import {
    isSolcordObservableStore,
    normalizeSolcordVoiceStateIds,
    resolveSolcordLocalVolumeAction,
    resolveSolcordStreamingReaders,
    resolveSolcordVoiceChannelReader,
    resolveSolcordVoiceNoteCapture,
    resolveSolcordVoiceStateReader,
    SOLCORD_DISCORD_VOLUME_CURVE,
    SOLCORD_VOICE_DEPENDENCIES,
    solcordVolumeConversionBehaves
} from "../../src/betterdiscord/modules/solcord/voice-adapter-capabilities";

const observable = {
    addChangeListener() {},
    removeChangeListener() {}
};
const USER_A = "12345678901234567";
const USER_B = "234567890123456789";
const CHANNEL = "345678901234567890";

describe("Solcord volatile voice adapter capabilities", () => {
    test("declares no external runtime library dependency", () => {
        expect(SOLCORD_VOICE_DEPENDENCIES.externalLibraries).toEqual([]);
        expect(SOLCORD_VOICE_DEPENDENCIES.discordStores).toContain("VoiceStateStore");
        expect(SOLCORD_VOICE_DEPENDENCIES.browserApis).toEqual(["MediaDevices.getUserMedia", "MediaRecorder"]);
    });

    test("normalizes reviewed voice-state container variants and rejects ambiguous non-empty data", () => {
        expect(normalizeSolcordVoiceStateIds(new Map([[USER_A, {userId: USER_A}], [USER_B, {user: {id: USER_B}}]]))).toEqual([USER_A, USER_B]);
        expect(normalizeSolcordVoiceStateIds(new Set([USER_A, USER_B]))).toEqual([USER_A, USER_B]);
        expect(normalizeSolcordVoiceStateIds([{user_id: USER_A}, {id: USER_B}])).toEqual([USER_A, USER_B]);
        expect(normalizeSolcordVoiceStateIds({[USER_A]: {selfMute: false}, [USER_B]: {userId: USER_B}})).toEqual([USER_A, USER_B]);
        expect(normalizeSolcordVoiceStateIds([])).toEqual([]);
        expect(normalizeSolcordVoiceStateIds([{selfMute: false}])).toBeUndefined();
        expect(normalizeSolcordVoiceStateIds(new Date())).toBeUndefined();
    });

    test("requires observable selected-channel and voice-state stores", () => {
        const selected = {...observable, channelId: CHANNEL, getVoiceChannelId() {return this.channelId;}};
        const selectedCapability = resolveSolcordVoiceChannelReader(selected);
        expect(selectedCapability.state).toBe("available");
        expect(selectedCapability.value?.()).toBe(CHANNEL);
        selected.channelId = "../bad";
        expect(() => selectedCapability.value?.()).toThrow("SelectedVoiceChannelShapeDrifted");

        const states = {...observable, getVoiceStatesForChannel: (channelId: string) => ({[channelId]: {userId: channelId}})};
        const stateCapability = resolveSolcordVoiceStateReader(states);
        expect(stateCapability.value?.(CHANNEL)).toEqual([CHANNEL]);
        expect(() => stateCapability.value?.("../bad")).toThrow("VoiceChannelIdInvalid");
        expect(resolveSolcordVoiceStateReader({getVoiceStatesForChannel: () => []}).state).toBe("unavailable");
        expect(isSolcordObservableStore(states)).toBeTrue();
    });

    test("supports both reviewed current-stream reader variants without treating drift as no viewers", () => {
        const current = {...observable, getCurrentUserActiveStream: () => ({id: "stream"}), getViewerIds: () => [USER_A]};
        const modern = resolveSolcordStreamingReaders(current);
        expect(modern.state).toBe("available");
        expect(modern.value?.viewerIds(modern.value.currentStream())).toEqual([USER_A]);

        const legacy = {...observable, getStreamerActiveStreamMetadata: () => ({id: "legacy"}), getViewerIds: () => new Set([USER_B])};
        expect(resolveSolcordStreamingReaders(legacy).value?.viewerIds({})).toEqual([USER_B]);

        const drifted = {...observable, getCurrentUserActiveStream: () => ({}), getViewerIds: () => [{viewer: "unknown"}]};
        expect(() => resolveSolcordStreamingReaders(drifted).value?.viewerIds({})).toThrow("StreamViewerSnapshotShapeDrifted");
    });

    test("bounds local volume and detects action ownership replacement before mutation", () => {
        const applied: Array<[string, number]> = [];
        const module = {setLocalVolume(userId: string, value: number) {applied.push([userId, value]);}};
        // Before Discord loads its own conversion, Solcord uses Discord's slider curve.
        const curveOnly = resolveSolcordLocalVolumeAction(module);
        expect(curveOnly.state).toBe("available");
        expect(curveOnly.detail).toContain("Discord's volume curve");
        curveOnly.value?.apply(USER_A, 50);
        expect(applied.pop()?.[1]).toBeCloseTo(SOLCORD_DISCORD_VOLUME_CURVE.perceptualToAmplitude(50), 9);
        // Discord's curve: 2.8 power below 100%, 6 dB per 100 points above; 0 and 100 fixed.
        expect(SOLCORD_DISCORD_VOLUME_CURVE.perceptualToAmplitude(50)).toBeCloseTo(100 * 0.5 ** 2.8, 9);
        expect(SOLCORD_DISCORD_VOLUME_CURVE.perceptualToAmplitude(200)).toBeCloseTo(100 * 10 ** 0.3, 9);
        expect(SOLCORD_DISCORD_VOLUME_CURVE.perceptualToAmplitude(100)).toBe(100);
        expect(SOLCORD_DISCORD_VOLUME_CURVE.amplitudeToPerceptual(0)).toBe(0);
        for (const percent of [1, 25, 50, 99, 100, 150, 200]) expect(SOLCORD_DISCORD_VOLUME_CURVE.amplitudeToPerceptual(SOLCORD_DISCORD_VOLUME_CURVE.perceptualToAmplitude(percent))).toBeCloseTo(percent, 9);
        expect(solcordVolumeConversionBehaves(SOLCORD_DISCORD_VOLUME_CURVE)).toBeTrue();
        // A stand-in for Discord's slider conversion: the stored amplitude differs from the shown percentage.
        // A conversion shaped like Discord's (-50 dB at 0, unity at 100, +6 dB at 200).
        const perceptualToAmplitude = (value: number) => value === 0 ? 0 : 100 * 10 ** ((value > 100 ? (value - 100) / 100 * 6 : value - 100) / 20 * (value > 100 ? 1 : 0.5));
        const amplitudeToPerceptual = (value: number) => {
            if (value === 0) return 0;
            const decibels = 20 * Math.log10(value / 100);
            return decibels > 0 ? 100 + decibels / 6 * 100 : 100 + decibels * 2;
        };
        // Something with the same maths in its source but a different meaning is rejected for the curve.
        const lookAlike = resolveSolcordLocalVolumeAction(module, {perceptualToAmplitude: (value: number) => value * 2, amplitudeToPerceptual: (value: number) => value / 2});
        lookAlike.value?.apply(USER_A, 150);
        expect(applied.pop()?.[1]).toBeCloseTo(SOLCORD_DISCORD_VOLUME_CURVE.perceptualToAmplitude(150), 9);
        const capability = resolveSolcordLocalVolumeAction(module, {perceptualToAmplitude, amplitudeToPerceptual}, {getLocalVolume: userId => userId === USER_A ? perceptualToAmplitude(150) : 100});
        expect(capability.state).toBe("available");
        capability.value?.apply(USER_A, 175);
        expect(applied).toHaveLength(1);
        expect(applied[0][1]).toBeCloseTo(perceptualToAmplitude(175), 6);
        expect(applied[0][1]).not.toBe(175);
        expect(capability.value?.currentPercent(USER_A)).toBe(150);
        expect(capability.value?.currentPercent("bad")).toBeUndefined();
        expect(() => capability.value?.apply("bad", 100)).toThrow("LocalVolumeUserIdInvalid");
        expect(() => capability.value?.apply(USER_A, 201)).toThrow("LocalVolumePercentInvalid");

        module.setLocalVolume = () => {};
        expect(capability.value?.validateOwnership()).toBeFalse();
        expect(() => capability.value?.apply(USER_A, 100)).toThrow("LocalVolumeActionOwnershipDrifted");
    });

    test("reports voice recording as available, never Ready, before permission and preview", () => {
        expect(resolveSolcordVoiceNoteCapture({mediaDevices: {getUserMedia() {}}, mediaRecorder: class {}})).toEqual(expect.objectContaining({state: "available", value: true}));
        expect(resolveSolcordVoiceNoteCapture({mediaDevices: {}, mediaRecorder: class {}}).state).toBe("unavailable");
        expect(resolveSolcordVoiceNoteCapture({mediaDevices: {getUserMedia() {}}, mediaRecorder: undefined}).state).toBe("unavailable");
    });
});
