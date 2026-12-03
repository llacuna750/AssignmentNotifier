// Subject dialog, logo upload, and subject-list behavior.
import { confirmDelete } from './delete-confirmation.js';
import { clearToast, showToast } from './notifications.js';

// * Opens the subject dialog and saves subjects to the authenticated API.
function subjectDialog() {
    const apiBaseUrl = window.API_BASE_URL;
    const addButton = document.getElementById('open-subject-dialog');
    const dialog = document.getElementById('subject-dialog');
    const form = document.getElementById('add-subject-form');
    const dialogTitle = document.getElementById('subject-dialog-title');
    const titleInput = document.getElementById('subject-title');
    const instructorInput = document.getElementById('subject-instructor');
    const logoInput = document.getElementById('subject-logo');
    const logoPreview = document.getElementById('subject-logo-preview');
    const logoName = document.getElementById('subject-logo-name');
    const logoHelp = document.getElementById('subject-logo-help');
    const logoIcon = document.querySelector('.subject-upload-icon');
    const logoError = document.getElementById('subject-logo-error');
    const dialogStatus = document.getElementById('subject-dialog-status');
    const feedback = document.getElementById('subject-feedback');
    const subjectSection = document.getElementById('subjects-section');
    const subjectList = document.getElementById('subject-list');
    const saveButton = document.getElementById('save-subject-button');

    if (!addButton || !dialog || !form || !subjectList) return;

    const maxLogoBytes = 5 * 1024 * 1024;
    let logoDataUrl = '';
    let logoPreviewUrl = '';
    let isSaving = false;
    let editingSubjectId = null;
    let pendingToastMessage = '';

    function readBlobAsDataUrl(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.addEventListener('load', () => resolve(reader.result));
            reader.addEventListener('error', () => reject(new Error('Could not read the selected image.')));
            reader.readAsDataURL(blob);
        });
    }

    async function prepareLogo(file) {
        if (file.size > maxLogoBytes) {
            throw new Error('Choose an image smaller than 5 MB.');
        }

        const supportedTypes = ['image/png', 'image/jpeg', 'image/svg+xml'];
        if (!supportedTypes.includes(file.type)) {
            throw new Error('Choose a PNG, JPG, or SVG image.');
        }

        let imageSource = file;
        if (file.type === 'image/svg+xml') {
            const svgMarkup = await file.text();
            const unsafeSvgContent = /<!DOCTYPE|<!ENTITY|<script\b|<foreignObject\b|<style\b|\son[a-z][\w:-]*\s*=|\b(?:href|src)\s*=|url\s*\(|@import|javascript:/i;
            if (unsafeSvgContent.test(svgMarkup)) {
                throw new Error('This SVG uses unsupported content. Try a PNG or JPG instead.');
            }
            imageSource = new Blob([svgMarkup], { type: 'image/svg+xml' });
        }

        let bitmap;
        try {
            bitmap = await createImageBitmap(imageSource);
        } catch {
            throw new Error('The selected file is not a valid image.');
        }

        if (!bitmap.width || !bitmap.height) {
            bitmap.close();
            throw new Error('The selected image has invalid dimensions.');
        }

        const maxDimension = 512;
        const resizeFactor = Math.min(1, maxDimension / bitmap.width, maxDimension / bitmap.height);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * resizeFactor));
        canvas.height = Math.max(1, Math.round(bitmap.height * resizeFactor));

        const context = canvas.getContext('2d');
        if (!context) {
            bitmap.close();
            throw new Error('Image preview is not available in this browser.');
        }

        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();

        const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!pngBlob || pngBlob.size > maxLogoBytes) {
            throw new Error('Could not prepare this image. Try a smaller PNG or JPG.');
        }

        return {
            dataUrl: await readBlobAsDataUrl(pngBlob),
            previewUrl: URL.createObjectURL(pngBlob),
        };
    }

    function clearLogoPreview() {
        logoDataUrl = '';
        if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
        logoPreviewUrl = '';
        if (logoPreview) {
            logoPreview.removeAttribute('src');
            logoPreview.hidden = true;
        }
        if (logoIcon) logoIcon.hidden = false;
        if (logoName) logoName.textContent = 'Attach logo or profile';
        if (logoHelp) logoHelp.textContent = 'PNG, JPG or SVG (max 5 MB)';
        if (logoError) logoError.textContent = '';
        if (logoInput) logoInput.value = '';
    }

    function getSubjectLogoUrl(subject) {
        if (!subject.logo_path) return '';

        try {
            const logoUrl = new URL(subject.logo_path, apiBaseUrl);
            if (logoUrl.origin !== new URL(apiBaseUrl).origin) return '';
            if (!logoUrl.pathname.startsWith('/uploads/subjects/')) return '';
            return logoUrl.href;
        } catch {
            return '';
        }
    }

    function makeSubjectAction(label, className, iconMarkup, onClick) {
        const button = document.createElement('button');
        button.className = `subject-action-button ${className}`;
        button.type = 'button';
        button.setAttribute('aria-label', `${label} subject`);
        button.title = label;
        if (iconMarkup) button.innerHTML = iconMarkup;
        else button.textContent = label;

        let animationFrame = 0;
        let keyboardEffectStarted = false;

        function playRadomirEffect() {
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

            cancelAnimationFrame(animationFrame);
            button.classList.remove('is-radomir-click');
            animationFrame = requestAnimationFrame(() => {
                if (button.isConnected) button.classList.add('is-radomir-click');
            });
        }

        button.addEventListener('pointerdown', (event) => {
            if (event.isPrimary && event.button === 0) playRadomirEffect();
        });
        button.addEventListener('keydown', (event) => {
            if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) {
                keyboardEffectStarted = true;
                playRadomirEffect();
            }
        });
        button.addEventListener('animationend', (event) => {
            if (event.animationName === 'subject-action-radomir') {
                button.classList.remove('is-radomir-click');
            }
        });
        button.addEventListener('click', (event) => {
            // Some assistive technologies activate buttons without pointer or key events.
            if (event.detail === 0 && !keyboardEffectStarted) playRadomirEffect();
            keyboardEffectStarted = false;
        });
        button.addEventListener('click', onClick);
        return button;
    }

    function createSubjectCard(subject) {
        const card = document.createElement('article');
        card.className = 'subject-card';
        card.dataset.subjectId = String(subject.id);
        card.tabIndex = 0;
        card.setAttribute('role', 'group');
        card.setAttribute('aria-label', `${subject.title}, instructor ${subject.instructor}`);

        const mainContent = document.createElement('div');
        mainContent.className = 'subject-card-main';

        const logoUrl = getSubjectLogoUrl(subject);
        if (logoUrl) {
            const logo = document.createElement('img');
            logo.src = logoUrl;
            logo.alt = '';
            logo.loading = 'lazy';
            logo.addEventListener('error', () => {
                logo.replaceWith(makeSubjectPlaceholder(subject.title));
            }, { once: true });
            mainContent.append(logo);
        } else {
            mainContent.append(makeSubjectPlaceholder(subject.title));
        }

        const copy = document.createElement('div');
        copy.className = 'subject-card-copy';

        const title = document.createElement('h3');
        title.textContent = subject.title;
        const instructor = document.createElement('p');
        instructor.textContent = subject.instructor;
        copy.append(title, instructor);
        mainContent.append(copy);
        card.append(mainContent);

        const actions = document.createElement('div');
        actions.className = 'subject-card-actions';
        const editButton = makeSubjectAction(
            'Update',
            'subject-action-edit',
            '',
            () => openSubjectDialog(subject),
        );
        const deleteButton = makeSubjectAction(
            'Delete',
            'subject-action-delete',
            '',
            () => deleteSubject(subject, card),
        );
        editButton.setAttribute('aria-label', `Update ${subject.title}`);
        deleteButton.setAttribute('aria-label', `Delete ${subject.title}`);
        actions.append(editButton, deleteButton);
        card.append(actions);

        card.addEventListener('click', (event) => {
            if (!window.matchMedia('(hover: none)').matches) return;
            if (event.target.closest('.subject-action-button')) return;

            const willOpen = card.dataset.actionsOpen !== 'true';
            subjectList.querySelectorAll('.subject-card[data-actions-open="true"]').forEach((openCard) => {
                if (openCard !== card) {
                    delete openCard.dataset.actionsOpen;
                    if (openCard.contains(document.activeElement)) document.activeElement.blur();
                }
            });

            if (willOpen) card.dataset.actionsOpen = 'true';
            else delete card.dataset.actionsOpen;
        });

        return card;
    }

    function addSubjectCard(subject, newest = false) {
        const card = createSubjectCard(subject);
        if (newest) subjectList.prepend(card);
        else subjectList.append(card);
        subjectSection.hidden = false;
    }

    function makeSubjectPlaceholder(title = '') {
        const placeholder = document.createElement('span');
        placeholder.className = 'subject-card-placeholder';
        placeholder.setAttribute('aria-hidden', 'true');
        placeholder.textContent = title.trim().charAt(0).toUpperCase() || '+';
        return placeholder;
    }

    async function loadSubjects() {
        try {
            const response = await fetch(`${apiBaseUrl}/api/v1/subjects`, {
                credentials: 'include',
            });
            if (!response.ok) return;

            const result = await response.json();
            if (!Array.isArray(result.data)) return;

            subjectList.replaceChildren();
            result.data.forEach((subject) => addSubjectCard(subject));
            subjectSection.hidden = result.data.length === 0;
        } catch {
            // * Loading subjects should not block opening or using the form.
        }
    }

    function openSubjectDialog(subject = null) {
        form.reset();
        clearLogoPreview();
        dialogStatus.textContent = '';
        feedback.textContent = '';
        clearToast();
        editingSubjectId = subject ? subject.id : null;

        const isEditing = editingSubjectId !== null;
        dialogTitle.textContent = isEditing ? 'Update Subject' : 'Add Subject';
        saveButton.textContent = isEditing ? 'Update Subject' : 'Save Subject';
        titleInput.value = subject?.title ?? '';
        instructorInput.value = subject?.instructor ?? '';

        const currentLogoUrl = subject ? getSubjectLogoUrl(subject) : '';
        if (currentLogoUrl) {
            logoPreview.src = currentLogoUrl;
            logoPreview.hidden = false;
            logoIcon.hidden = true;
            logoName.textContent = 'Current logo';
            logoHelp.textContent = 'Choose a new image to replace it';
        }

        dialog.showModal();
        titleInput.focus({ preventScroll: true });
    }

    async function deleteSubject(subject, card) {
        const deleted = await confirmDelete({
            itemType: 'subject',
            itemName: subject.title,
            onDelete: async () => {
                const actionButtons = card.querySelectorAll('.subject-action-button');
                actionButtons.forEach((button) => {
                    button.disabled = true;
                });
                try {
                    const response = await fetch(`${apiBaseUrl}/api/v1/subjects/${subject.id}`, {
                        method: 'DELETE',
                        credentials: 'include',
                    });
                    const result = await response.json().catch(() => ({}));

                    if (!response.ok) {
                        throw new Error(result.message || 'Could not delete this subject. Please try again.');
                    }

                    card.remove();
                    subjectSection.hidden = subjectList.children.length === 0;
                } catch (error) {
                    actionButtons.forEach((button) => {
                        button.disabled = false;
                    });
                    throw error;
                }
            },
        });

        if (deleted) showToast('Subject deleted successfully.', 'success');
    }
    addButton.addEventListener('click', () => {
        openSubjectDialog();
    });

    dialog.querySelectorAll('[data-close-subject-dialog]').forEach((button) => {
        button.addEventListener('click', () => {
            if (!isSaving) dialog.close();
        });
    });

    dialog.addEventListener('click', (event) => {
        if (event.target === dialog && !isSaving) dialog.close();
    });

    dialog.addEventListener('cancel', (event) => {
        if (isSaving) event.preventDefault();
    });

    dialog.addEventListener('close', () => {
        form.reset();
        clearLogoPreview();
        dialogStatus.textContent = '';
        editingSubjectId = null;
        dialogTitle.textContent = 'Add Subject';
        isSaving = false;
        saveButton.disabled = false;
        saveButton.textContent = 'Save Subject';
        saveButton.removeAttribute('aria-busy');
        if (pendingToastMessage) {
            showToast(pendingToastMessage, 'success');
            pendingToastMessage = '';
        }
    });

    logoInput.addEventListener('change', async () => {
        const file = logoInput.files?.[0];
        clearLogoPreview();
        if (!file) return;

        try {
            const preparedLogo = await prepareLogo(file);
            logoDataUrl = preparedLogo.dataUrl;
            logoPreviewUrl = preparedLogo.previewUrl;
            logoPreview.src = logoPreviewUrl;
            logoPreview.hidden = false;
            logoIcon.hidden = true;
            logoName.textContent = file.name;
            logoHelp.textContent = 'Image ready to save with this subject';
        } catch (error) {
            logoError.textContent = error instanceof Error
                ? error.message
                : 'Could not prepare the selected image.';
        }
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        dialogStatus.textContent = '';
        logoError.textContent = '';

        if (!form.reportValidity()) return;

        const subjectId = editingSubjectId;
        const isEditing = subjectId !== null;
        isSaving = true;
        saveButton.disabled = true;
        saveButton.setAttribute('aria-busy', 'true');
        saveButton.textContent = isEditing ? 'Updating…' : 'Saving…';

        try {
            const payload = {
                title: titleInput.value.trim(),
                instructor: instructorInput.value.trim(),
            };
            if (logoDataUrl) payload.logo_data_url = logoDataUrl;
            else if (!isEditing) payload.logo_data_url = null;

            const response = await fetch(
                `${apiBaseUrl}/api/v1/subjects${isEditing ? `/${subjectId}` : ''}`,
                {
                method: isEditing ? 'PUT' : 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                },
            );
            const result = await response.json().catch(() => ({}));

            if (!response.ok) {
                throw new Error(result.message || 'Could not save this subject. Please try again.');
            }

            const subject = result.data;
            if (subject) {
                if (isEditing) {
                    const existingCard = [...subjectList.querySelectorAll('.subject-card')]
                        .find((card) => card.dataset.subjectId === String(subjectId));
                    const updatedCard = createSubjectCard(subject);
                    if (existingCard) existingCard.replaceWith(updatedCard);
                    else addSubjectCard(subject, true);
                } else {
                    addSubjectCard(subject, true);
                }
            }
            if (isEditing) pendingToastMessage = 'Subject updated successfully.';
            else feedback.textContent = 'Subject saved successfully.';
            dialog.close();
        } catch (error) {
            dialogStatus.textContent = error instanceof Error
                ? error.message
                : 'Could not save this subject. Please try again.';
        } finally {
            if (dialog.open) {
                isSaving = false;
                saveButton.disabled = false;
                saveButton.removeAttribute('aria-busy');
                saveButton.textContent = editingSubjectId !== null ? 'Update Subject' : 'Save Subject';
            }
        }
    });

    document.addEventListener('click', (event) => {
        if (subjectList.contains(event.target)) return;

        subjectList.querySelectorAll('.subject-card[data-actions-open="true"]').forEach((card) => {
            delete card.dataset.actionsOpen;
            if (card.contains(document.activeElement)) document.activeElement.blur();
        });
    });

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;

        subjectList.querySelectorAll('.subject-card').forEach((card) => {
            if (card.dataset.actionsOpen !== 'true' && !card.contains(document.activeElement)) return;
            delete card.dataset.actionsOpen;
            if (card.contains(document.activeElement)) document.activeElement.blur();
        });
    });

    loadSubjects();
}

subjectDialog();
