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
        return g.tabs
            .filter(t => t.input instanceof TabInputText)
            .map(t => ({ ...t, uri: (t.input as TabInputText).uri }))
            .sort((a, b) => {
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
    });
}

export async function sortActiveEditor(openedEditors: Array<String>) {
    const sortedEditors = sortTabGroupEditors([window.tabGroups.activeTabGroup]);
    
    // Count pinned editors to determine the starting position for unpinned editors
    const pinnedEditorsCount = sortedEditors.filter(editor => editor.isPinned).length;
    let unpinnedEditorIndex = 0;

    for (let i = 0; i < sortedEditors.length; i++) {
        if (openedEditors.includes(sortedEditors[i].uri.path)) {
            try {
                if (sortedEditors[i].isPinned === false) {
                    // Position unpinned editors after all pinned editors
                    await commands.executeCommand('moveActiveEditor', { to: 'position', value: pinnedEditorsCount + unpinnedEditorIndex + 1 });
                }
                // If the editor is pinned, don't move it
            } catch (error: any) {
                window.showErrorMessage(error.message ?? 'Unknown Exception');
            }
            break;
        }
        
        // Count unpinned editors we've passed
        if (sortedEditors[i].isPinned === false) {
            unpinnedEditorIndex++;
        }
    }
}

export async function sortAllOpenedEditors(tabGroups: readonly TabGroup[]) {
    const sortedEditors = sortTabGroupEditors(tabGroups);
    const lastActiveEditor = window.activeTextEditor;
    const increment = 100 / sortedEditors.length;

    // Count pinned editors to determine the starting position for unpinned editors
    const pinnedEditorsCount = sortedEditors.filter(editor => editor.isPinned).length;

    await window.withProgress(progressOptions, async (progress, cancellationToken) => {
        let unpinnedEditorIndex = 0;
        
        for (let i = 0; i < sortedEditors.length; i++) {
            if (cancellationToken.isCancellationRequested) {
                break;
            }

            progress.report({ message: `${i + 1}/${sortedEditors.length}` });

            if (sortedEditors[i].isPinned === false) {
                try {
                    await window.showTextDocument(sortedEditors[i].uri, { preview: false, viewColumn: sortedEditors[i].group.viewColumn });
                    // Position unpinned editors after all pinned editors
                    await commands.executeCommand('moveActiveEditor', { to: 'position', value: pinnedEditorsCount + unpinnedEditorIndex + 1 });
                    unpinnedEditorIndex++;
                } catch (error: any) {
                    window.showErrorMessage(error.message ?? 'Unknown Exception');
                }
            }

            progress.report({ increment });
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
