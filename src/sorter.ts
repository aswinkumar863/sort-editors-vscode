import { basename } from 'path';
import {
    commands, ProgressLocation, ProgressOptions, TabGroup, TabInputText, window, workspace
} from 'vscode';

import { CONFIG } from './configuration';

const collator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: 'base',
    ignorePunctuation: true
});

const progressOptions: ProgressOptions = {
    location: ProgressLocation.Notification,
    title: 'Sorting editors',
    cancellable: true
};

function sortTabGroupEditors(tabGroups: readonly TabGroup[]) {
    const formatPath = (a: string) => CONFIG.sortEditorsOrder === 'alphabetical' ? basename(a) : a;

    return tabGroups.flatMap(g => {
        // Get all tabs and separate text editors from other types (terminals, etc.)
        const allTabs = g.tabs.map((t, index) => ({ ...t, originalIndex: index }));
        const textEditorTabs = allTabs
            .filter(t => t.input instanceof TabInputText)
            .map(t => ({ ...t, uri: (t.input as TabInputText).uri }));

        // Sort only the text editor tabs
        const sortedTextEditors = textEditorTabs.sort((a, b) => {
            // Handle pinned editors: pinned editors should always come first
            if (a.isPinned && !b.isPinned) {
                return -1; // a comes before b
            }
            if (!a.isPinned && b.isPinned) {
                return 1; // b comes before a
            }
            if (a.isPinned && b.isPinned) {
                return 0; // maintain original order for pinned editors
            }
            // Both are unpinned, sort alphabetically
            return collator.compare(formatPath(a.uri.path), formatPath(b.uri.path));
        });

        return sortedTextEditors;
    });
}

export async function sortActiveEditor(openedEditors: Array<String>) {
    const tabGroup = window.tabGroups.activeTabGroup;
    const allTabs = tabGroup.tabs;

    // Get only text editor tabs for sorting
    const textEditorTabs = allTabs
        .filter(t => t.input instanceof TabInputText)
        .map(t => ({ ...t, uri: (t.input as TabInputText).uri }));

    // Sort text editor tabs
    const formatPath = (a: string) => CONFIG.sortEditorsOrder === 'alphabetical' ? basename(a) : a;
    const sortedTextEditors = textEditorTabs.sort((a, b) => {
        // Handle pinned editors: pinned editors should always come first
        if (a.isPinned && !b.isPinned) {
            return -1; // a comes before b
        }
        if (!a.isPinned && b.isPinned) {
            return 1; // b comes before a
        }
        if (a.isPinned && b.isPinned) {
            return 0; // maintain original order for pinned editors
        }
        // Both are unpinned, sort alphabetically
        return collator.compare(formatPath(a.uri.path), formatPath(b.uri.path));
    });

    // Find the target editor in our sorted list
    const targetEditor = sortedTextEditors.find(editor =>
        openedEditors.includes(editor.uri.path)
    );

    if (!targetEditor || targetEditor.isPinned) {
        return; // Don't move pinned editors
    }

    // Calculate the correct position considering all tabs (including non-text editors)
    const targetIndex = sortedTextEditors.indexOf(targetEditor);
    const pinnedTextEditorsCount = sortedTextEditors.filter(e => e.isPinned).length;

    // Count non-text editor tabs that come before our target position
    let nonTextEditorsBeforeTarget = 0;
    let textEditorsSeen = 0;

    for (const tab of allTabs) {
        if (tab.input instanceof TabInputText) {
            if (textEditorsSeen === pinnedTextEditorsCount + (targetIndex - pinnedTextEditorsCount)) {
                break;
            }
            textEditorsSeen++;
        } else {
            // This is a non-text editor (terminal, etc.)
            nonTextEditorsBeforeTarget++;
        }
    }

    const finalPosition = pinnedTextEditorsCount + (targetIndex - pinnedTextEditorsCount) + nonTextEditorsBeforeTarget + 1;

    try {
        await commands.executeCommand('moveActiveEditor', { to: 'position', value: finalPosition });
    } catch (error: any) {
        window.showErrorMessage(error.message ?? 'Unknown Exception');
    }
}

export async function sortAllOpenedEditors(tabGroups: readonly TabGroup[]) {
    const lastActiveEditor = window.activeTextEditor;

    await window.withProgress(progressOptions, async (progress, cancellationToken) => {
        for (const tabGroup of tabGroups) {
            if (cancellationToken.isCancellationRequested) {
                break;
            }

            const allTabs = tabGroup.tabs;

            // Get only text editor tabs for sorting
            const textEditorTabs = allTabs
                .filter(t => t.input instanceof TabInputText)
                .map(t => ({ ...t, uri: (t.input as TabInputText).uri }));

            if (textEditorTabs.length === 0) {
                continue; // Skip if no text editors in this group
            }

            // Sort text editor tabs
            const formatPath = (a: string) => CONFIG.sortEditorsOrder === 'alphabetical' ? basename(a) : a;
            const sortedTextEditors = textEditorTabs.sort((a, b) => {
                // Handle pinned editors: pinned editors should always come first
                if (a.isPinned && !b.isPinned) {
                    return -1; // a comes before b
                }
                if (!a.isPinned && b.isPinned) {
                    return 1; // b comes before a
                }
                if (a.isPinned && b.isPinned) {
                    return 0; // maintain original order for pinned editors
                }
                // Both are unpinned, sort alphabetically
                return collator.compare(formatPath(a.uri.path), formatPath(b.uri.path));
            });

            const pinnedTextEditorsCount = sortedTextEditors.filter(e => e.isPinned).length;
            const unpinnedEditors = sortedTextEditors.filter(e => !e.isPinned);
            const increment = 100 / (unpinnedEditors.length || 1);

            // Process only unpinned editors
            for (let i = 0; i < unpinnedEditors.length; i++) {
                if (cancellationToken.isCancellationRequested) {
                    break;
                }

                progress.report({ message: `${i + 1}/${unpinnedEditors.length}` });

                const editor = unpinnedEditors[i];

                try {
                    await window.showTextDocument(editor.uri, { preview: false, viewColumn: editor.group.viewColumn });

                    // Calculate position considering all tabs (including non-text editors)
                    let nonTextEditorsBeforeTarget = 0;
                    let textEditorsSeen = 0;

                    for (const tab of allTabs) {
                        if (tab.input instanceof TabInputText) {
                            if (textEditorsSeen === pinnedTextEditorsCount + i) {
                                break;
                            }
                            textEditorsSeen++;
                        } else {
                            // This is a non-text editor (terminal, etc.)
                            nonTextEditorsBeforeTarget++;
                        }
                    }

                    const finalPosition = pinnedTextEditorsCount + i + nonTextEditorsBeforeTarget + 1;
                    await commands.executeCommand('moveActiveEditor', { to: 'position', value: finalPosition });
                } catch (error: any) {
                    window.showErrorMessage(error.message ?? 'Unknown Exception');
                }

                progress.report({ increment });
            }
        }
    });

    if (lastActiveEditor) {
        try {
            await window.showTextDocument(lastActiveEditor.document, { viewColumn: lastActiveEditor.viewColumn });
        } catch (error: any) {
            window.showErrorMessage(error.message ?? 'Unknown Exception');
        }
    }
}
