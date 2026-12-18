import config from "@stores/config";
import type {ChangelogProps} from "@ui/modals/changelog";

// fixed, improved, added, progress
export default {
    title: "Solcord",
    subtitle: `v${config.get("version")}`,
    // https://youtu.be/BZq1eb9d0HI?si=67V2eArlF4atnGnz
    // video: "https://www.youtube.com/embed/BZq1eb9d0HI?si=67V2eArlF4atnGnz&vq=hd720p&hd=1&rel=0&showinfo=0&mute=0&loop=1&autohide=1",
    // banner: "https://i.imgur.com/wuh5yMK.png",
    blurb: "Message History is on by default and keeps what other people delete or edit, in servers too. Solcord does about 60% less work while Discord is busy, and Strict Privacy blocks more.",
    changes: [
        {
            type: "added",
            title: "Message History, on by default",
            items: [
                "Keeps a server message at the moment someone deletes or edits it, with its earlier text; other server messages are not saved",
                "Keeps DMs and group DMs in full, encrypted on this computer for 7 days unless you change it",
                "Turn it off or change what it keeps in User Settings, Open Solcord Suite, Message History"
            ]
        },
        {
            type: "improved",
            title: "Lighter and steadier",
            items: [
                "About 60% less of Solcord's own work while Discord's page is busy",
                "Offers to keep waiting or reload without Solcord when Discord stops responding",
                "Quarantines a plugin whose patch keeps failing, and removes patches a stopped plugin left behind"
            ]
        },
        {
            type: "improved",
            title: "More private",
            items: [
                "Strict Privacy also blocks Discord's client metrics and every crash-report route",
                "Running-game detection is filtered without touching any other Discord event"
            ]
        },
        {
            type: "fixed",
            title: "Fixes",
            items: [
                "Pinned DMs move to the top of Discord's DM list",
                "Audio Console sets the volume you chose and shows the current one",
                "Fake Deafen works when Discord is set to another language",
                "Complete timestamps keep Discord's short time beside grouped messages and the (edited) label",
                "The character counter sits in the message box's button row",
                "Solcord's typeface and add-on catalog load again",
                "Solcord's settings appear the first time you open settings",
                "Notification Review finds every unread channel and thread",
                "Switching a Solcord profile no longer turns Message History off"
            ]
        }
    ]
} as ChangelogProps;
