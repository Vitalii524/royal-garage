"use strict";

/* ===== ЕЛЕМЕНТИ СТОРІНКИ ===== */

const openTopicButton =
    document.getElementById("openTopicButton");

const topicModal =
    document.getElementById("topicModal");

const topicForm =
    document.getElementById("topicForm");

const topicTitle =
    document.getElementById("topicTitle");

const topicCategory =
    document.getElementById("topicCategory");

const topicText =
    document.getElementById("topicText");

const topicModalTitle =
    document.getElementById("topicModalTitle");

const topicSubmitButton =
    document.getElementById("topicSubmitButton");

const topicAttachmentInput =
    document.getElementById("topicAttachmentInput");

const topicAttachmentPreview =
    document.getElementById("topicAttachmentPreview");

const topicAttachmentPreviewImage =
    document.getElementById("topicAttachmentPreviewImage");

const removeTopicAttachment =
    document.getElementById("removeTopicAttachment");

const topicAttachmentStatus =
    document.getElementById("topicAttachmentStatus");

const FORUM_TOPIC_MAX_IMAGE_FILE_SIZE =
    20 * 1024 * 1024;

const FORUM_TOPIC_IMAGE_MAX_WIDTH = 1280;
const FORUM_TOPIC_IMAGE_MAX_HEIGHT = 1280;
const FORUM_TOPIC_IMAGE_QUALITY = 0.75;

let editingTopicId = null;
let selectedTopicAttachment = null;

const forumSearch =
    document.getElementById("forumSearch");

const forumCategoryFilter =
    document.getElementById("forumCategoryFilter");

const forumTopics =
    document.getElementById("forumTopics");

const FORUM_STORAGE_KEY =
    "royalGarageForumTopics";


/* ===== ПОТОЧНИЙ КОРИСТУВАЧ ===== */

function loadCurrentUser() {
    if (typeof getCurrentUser === "function") {
        return getCurrentUser();
    }

    try {
        return JSON.parse(
            localStorage.getItem(
                "royalGarageCurrentUser"
            )
        );
    } catch (error) {
        console.error(
            "Не вдалося прочитати користувача:",
            error
        );

        return null;
    }
}

function getCurrentForumUser() {
    return loadCurrentUser();
}


/* ===== ЗАВАНТАЖЕННЯ ТЕМ ===== */

let topics = [];

async function loadForumTopics() {
    try {
        const response = await fetch(
            "/api/forum/topics"
        );

        const data =
            await response.json();

        if (!response.ok) {
            throw new Error(
                data.message ||
                "Не вдалося завантажити теми."
            );
        }

        topics = (data.topics || []).map(
            (topic) => ({
                id: topic.id,

                authorId:
                    topic.user_id,

                authorName:
                    topic.author_name,
                authorUrl: topic.author_url || '/forum.html?authorId='+encodeURIComponent(topic.user_id),

                title:
                    topic.title,

                category:
                    topic.category,

                text:
                    topic.content,

                attachment:
                    topic.attachment || null,

                createdAt:
                    topic.created_at,

                updatedAt:
                    topic.updated_at,

                likeUserIds: Array.isArray(topic.like_user_ids) ? topic.like_user_ids : [],
                followersCount: Number(topic.followers_count || 0),
                replies: Array.isArray(topic.replies)
                    ? topic.replies
                    : []
                
            })
        );

        renderForumTopics();
        if (new URLSearchParams(location.search).has('authorId')) document.getElementById('forumSeoTopic')?.remove();

        const urlParams =
    new URLSearchParams(
        window.location.search
    );

const topicId =
    urlParams.get(
        "topicId"
    );

if (topicId) {
    openTopicView(
        topicId
    );
}

    } catch (error) {
        console.error(
            "Не вдалося завантажити теми:",
            error
        );

        topics = [];
        renderForumTopics();
    }
}
function saveForumTopics() {
    // Тимчасово залишаємо,
    // поки переносимо лайки, відповіді та видалення в PostgreSQL.
} 


/* ===== ДОПОМІЖНІ ФУНКЦІЇ ===== */

function createForumId() {
    if (
        typeof crypto !== "undefined" &&
        typeof crypto.randomUUID === "function"
    ) {
        return crypto.randomUUID();
    }

    return `${Date.now()}-${Math.random()
        .toString(16)
        .slice(2)}`;
}

function escapeForumHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function forumTopicFileToDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(
            new Error("Не вдалося прочитати фото.")
        );

        reader.readAsDataURL(file);
    });
}

function loadForumTopicImage(dataUrl) {
    return new Promise((resolve, reject) => {
        const image = new Image();

        image.onload = () => resolve(image);
        image.onerror = () => reject(
            new Error("Не вдалося завантажити фото.")
        );

        image.src = dataUrl;
    });
}

async function compressForumTopicImage(file) {
    const originalDataUrl =
        await forumTopicFileToDataUrl(file);

    const image =
        await loadForumTopicImage(originalDataUrl);

    let width = image.naturalWidth;
    let height = image.naturalHeight;

    const scale = Math.min(
        1,
        FORUM_TOPIC_IMAGE_MAX_WIDTH / width,
        FORUM_TOPIC_IMAGE_MAX_HEIGHT / height
    );

    width = Math.round(width * scale);
    height = Math.round(height * scale);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");

    if (!context) {
        throw new Error(
            "Ваш браузер не підтримує обробку фото."
        );
    }

    context.drawImage(
        image,
        0,
        0,
        width,
        height
    );

    return canvas.toDataURL(
        "image/jpeg",
        FORUM_TOPIC_IMAGE_QUALITY
    );
}

function renderTopicAttachmentPreview() {
    const hasPhoto =
        Boolean(selectedTopicAttachment?.data);

    if (topicAttachmentStatus) {
        topicAttachmentStatus.textContent =
            hasPhoto
                ? "Фото додано"
                : "Фото не обов’язкове";
    }

    if (
        !topicAttachmentPreview ||
        !topicAttachmentPreviewImage
    ) {
        return;
    }

    if (!hasPhoto) {
        topicAttachmentPreview.hidden = true;
        topicAttachmentPreviewImage.removeAttribute("src");
        return;
    }

    topicAttachmentPreviewImage.hidden = selectedTopicAttachment.type === "video";
    if (selectedTopicAttachment.type === "video") topicAttachmentStatus.textContent = "Відео додано";
    topicAttachmentPreviewImage.src =
        selectedTopicAttachment.data;

    topicAttachmentPreview.hidden = false;
}

function clearTopicAttachment() {
    selectedTopicAttachment = null;

    if (topicAttachmentInput) {
        topicAttachmentInput.value = "";
    }

    renderTopicAttachmentPreview();
}

function resetTopicEditor() {
    editingTopicId = null;
    selectedTopicAttachment = null;

    topicForm?.reset();

    if (topicAttachmentInput) {
        topicAttachmentInput.value = "";
    }

    if (topicModalTitle) {
        topicModalTitle.textContent =
            "Створити тему";
    }

    if (topicSubmitButton) {
        topicSubmitButton.textContent =
            "Опублікувати тему";
    }

    renderTopicAttachmentPreview();
}

async function handleTopicAttachmentSelection(event) {
    const file = event.target.files?.[0];

    if (!file) {
        return;
    }

    if (file.type.startsWith("video/")) {
        event.target.disabled = true;
        try {
            const data = await uploadGarageVideo(file);
            selectedTopicAttachment = {type:"video",mimeType:file.type,name:file.name,data,originalSize:file.size};
            renderTopicAttachmentPreview();
        } catch(error) { alert(error.message); }
        finally { event.target.disabled = false; }
        return;
    }
    if (!file.type.startsWith("image/")) {
        alert("До теми можна додати лише фото.");
        event.target.value = "";
        return;
    }

    if (file.size > FORUM_TOPIC_MAX_IMAGE_FILE_SIZE) {
        alert(
            "Фото надто велике. Максимальний початковий розмір — 20 МБ."
        );
        event.target.value = "";
        return;
    }

    try {
        const compressedData =
            await compressForumTopicImage(file);

        selectedTopicAttachment = {
            type: "image",
            mimeType: "image/jpeg",
            name: file.name,
            originalSize: file.size,
            data: compressedData
        };

        renderTopicAttachmentPreview();
    } catch (error) {
        console.error(
            "Forum topic image prepare error:",
            error
        );

        alert(
            error.message ||
            "Не вдалося підготувати фото."
        );

        clearTopicAttachment();
    }
}

function openTopicEditor(topicId) {
    const currentUser =
        getCurrentForumUser();

    const topic = topics.find(
        (item) =>
            String(item.id) ===
            String(topicId)
    );

    if (!topic) {
        alert("Тему не знайдено.");
        return;
    }

    if (
        !currentUser?.id ||
        String(currentUser.id) !==
            String(topic.authorId)
    ) {
        alert(
            "Редагувати тему може лише її автор."
        );
        return;
    }

    editingTopicId = topic.id;

    topicTitle.value = topic.title || "";
    topicCategory.value = topic.category || "Загальне";
    topicText.value = topic.text || "";

    selectedTopicAttachment =
        topic.attachment?.data
            ? { ...topic.attachment }
            : null;

    if (topicAttachmentInput) {
        topicAttachmentInput.value = "";
    }

    if (topicModalTitle) {
        topicModalTitle.textContent =
            "Редагувати тему";
    }

    if (topicSubmitButton) {
        topicSubmitButton.textContent =
            "Зберегти зміни";
    }

    renderTopicAttachmentPreview();
    closeForumModal(topicViewModal);
    openForumModal(topicModal);
}

function formatForumDate(value) {
    if (!value) {
        return "Дата не вказана";
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "Дата не вказана";
    }

    return new Intl.DateTimeFormat(
        "uk-UA",
        {
            dateStyle: "medium",
            timeStyle: "short"
        }
    ).format(date);
}

function getUserName(user) {
    return (
        user?.name ||
        user?.email ||
        "Користувач"
    );
}

/* ===== РІВНІ ФОРУМУ ===== */

const FORUM_LEVELS = [
    {
        name: "Новачок",
        minPoints: 0
    },
    {
        name: "Учасник",
        minPoints: 10
    },
    {
        name: "Знавець",
        minPoints: 40
    },
    {
        name: "Профі",
        minPoints: 100
    },
    {
        name: "Експерт",
        minPoints: 250
    },
    {
        name: "Амбасадор",
        minPoints: 500
    }
];


function getForumUserPoints(userId) {
    let points = 0;

    topics.forEach((topic) => {
        const replies =
            Array.isArray(topic.replies)
                ? topic.replies
                : [];

        replies.forEach((reply) => {
            if (
                String(reply.authorId) !==
                String(userId)
            ) {
                return;
            }

            const likesCount =
                Array.isArray(reply.likeUserIds)
                    ? reply.likeUserIds.length
                    : 0;

            points += likesCount;

            if (reply.isHelpful) {
                points += 5;
            }

            if (reply.isExpertConfirmed) {
                points += 10;
            }
        });
    });

    return points;
}


function getForumUserLevel(userId) {
    const points =
        getForumUserPoints(userId);

    return [...FORUM_LEVELS]
        .reverse()
        .find(
            (level) =>
                points >= level.minPoints
        ) || FORUM_LEVELS[0];
}

function openForumModal(modal) {
    if (!modal) {
        return;
    }

    modal.classList.add("modal-open");
}

function closeForumModal(modal) {
    if (!modal) {
        return;
    }

    modal.classList.remove("modal-open");
}


/* ===== МОДАЛЬНЕ ВІКНО ТЕМИ ===== */

const topicViewModal =
    document.createElement("div");

topicViewModal.id = "topicViewModal";
topicViewModal.className = "modal";

topicViewModal.innerHTML = `
    <div class="modal-content">

        <button
            type="button"
            class="modal-close"
            id="closeTopicViewModal"
            aria-label="Закрити">
            ×
        </button>

        <div id="topicViewBody"></div>

    </div>
`;

document.body.appendChild(topicViewModal);

const topicViewBody =
    document.getElementById("topicViewBody");

const closeTopicViewModal =
    document.getElementById(
        "closeTopicViewModal"
    );


/* ===== ВІДОБРАЖЕННЯ СПИСКУ ТЕМ ===== */

function renderForumTopics() {
    const searchQuery =
        forumSearch.value
            .trim()
            .toLowerCase();

    const selectedCategory =
        forumCategoryFilter.value;

    const filteredTopics = topics
        .filter((topic) => {
            const searchableText = `
                ${topic.title || ""}
                ${topic.text || ""}
                ${topic.authorName || ""}
                ${topic.category || ""}
            `.toLowerCase();

            const matchesSearch =
                searchableText.includes(
                    searchQuery
                );

            const matchesCategory =
                selectedCategory === "all" ||
                topic.category === selectedCategory;

            return (
                (!new URLSearchParams(location.search).get('authorId') || String(topic.authorId) === new URLSearchParams(location.search).get('authorId')) &&
                matchesSearch &&
                matchesCategory
            );
        })
        .sort(
            (first, second) =>
                new Date(second.createdAt) -
                new Date(first.createdAt)
        );

    forumTopics.innerHTML = "";

    if (filteredTopics.length === 0) {
        forumTopics.innerHTML = `
            <p class="empty-message">
                Тем за цим запитом немає.
            </p>
        `;

        return;
    }

    const currentUser =
        getCurrentForumUser();

    filteredTopics.forEach((topic) => {
        const card =
            document.createElement("article");

        card.className =
            "forum-topic-card";

        const repliesCount =
            Array.isArray(topic.replies)
                ? topic.replies.length
                : 0;

        const isOwner =
            currentUser &&
            String(currentUser.id) ===
                String(topic.authorId);

        card.innerHTML = `
            <div class="forum-topic-header">

                <h2 class="forum-topic-title">
                    ${escapeForumHtml(topic.title)}
                </h2>

                <span class="forum-topic-category">
                    ${escapeForumHtml(
                        topic.category
                    )}
                </span>

            </div>

            <p class="forum-topic-text">
                ${escapeForumHtml(topic.text)}
            </p>

            ${renderTopicGallery(topic)}

            <div class="forum-topic-meta">

                <span>
                    👤
                    <a href="${escapeForumHtml(topic.authorUrl)}">${escapeForumHtml(topic.authorName)}</a>
                </span>

                <span>
                    🕒
                    ${formatForumDate(
                        topic.createdAt
                    )}
                </span>

                <span>
                    💬
                    ${repliesCount}
                    ${
                        repliesCount === 1
                            ? "відповідь"
                            : "відповідей"
                    }
                </span>

            </div>

            ${forumSocialActions(topic)}
            <div class="forum-topic-actions">

                <a
                    class="forum-topic-button"
                    href="/forum.html?topicId=${encodeURIComponent(
                        topic.id
                    )}"
                    data-action="open"
                    data-topic-id="${topic.id}">
                    Відкрити тему
                </a>

                ${
                    isOwner
                        ? `
                            <button
                                type="button"
                                class="forum-topic-button"
                                data-action="edit"
                                data-topic-id="${topic.id}">
                                ✏️ Редагувати
                            </button>

                            <button
                                type="button"
                                class="forum-topic-button"
                                data-action="delete"
                                data-topic-id="${topic.id}">
                                🗑 Видалити
                            </button>
                        `
                        : ""
                }

            </div>
        `;

        forumTopics.appendChild(card);
    });
}


/* ===== URL ОКРЕМОЇ ТЕМИ ===== */

function setForumTopicUrl(topicId) {
    const url =
        new URL(
            window.location.href
        );

    url.searchParams.set(
        "topicId",
        topicId
    );

    window.history.replaceState(
        {},
        "",
        url
    );
}

function clearForumTopicUrl() {
    const url =
        new URL(
            window.location.href
        );

    url.searchParams.delete(
        "topicId"
    );

    window.history.replaceState(
        {},
        "",
        url
    );
}


/* ===== ВІДКРИТТЯ ОКРЕМОЇ ТЕМИ ===== */

function openTopicView(topicId) {
    const topic = topics.find(
        (item) =>
            String(item.id) ===
            String(topicId)
    );

    if (!topic) {
        alert("Тему не знайдено.");
        return;
    }

    setForumTopicUrl(
        topic.id
    );

    document
        .getElementById(
            "forumSeoTopic"
        )
        ?.remove();

    const currentUser =
        getCurrentForumUser();

    const isOwner =
        currentUser?.id &&
        String(currentUser.id) ===
            String(topic.authorId);

    const replies = Array.isArray(topic.replies)
        ? topic.replies
        : [];

    topicViewBody.innerHTML = `
        <p class="forum-label">
            ${escapeForumHtml(topic.category)}
        </p>

        <h2>
            ${escapeForumHtml(topic.title)}
        </h2>

        <div class="forum-topic-meta">

            <span>
                👤
                <a href="${escapeForumHtml(topic.authorUrl)}">${escapeForumHtml(topic.authorName)}</a>
            </span>

            <span>
                🕒
                ${formatForumDate(
                    topic.createdAt
                )}
            </span>

        </div>

        <p class="forum-topic-text">
            ${escapeForumHtml(topic.text)}
        </p>

        ${renderTopicGallery(topic)}

        ${forumSocialActions(topic)}
        ${
            isOwner
                ? `
                    <div class="forum-topic-owner-actions">
                        <button
                            type="button"
                            class="forum-topic-button"
                            data-action="edit-topic"
                            data-topic-id="${topic.id}"
                        >
                            ✏️ Редагувати тему
                        </button>

                        <button
                            type="button"
                            class="forum-topic-button"
                            data-action="delete-topic"
                            data-topic-id="${topic.id}"
                        >
                            🗑 Видалити тему
                        </button>
                    </div>
                `
                : ""
        }

        <hr>

        <h3>
            Відповіді (${replies.length})
        </h3>

        <div id="topicRepliesList">
            ${
                replies.length === 0
                    ? `
                        <p class="empty-message">
                            Відповідей поки немає.
                        </p>
                    `
                    : replies
                        .map(
                            (reply) => `
                                <article
                                    class="forum-topic-card">

                                    <p class="forum-topic-text">
                                        ${escapeForumHtml(
                                            reply.text
                                        )}
                                    </p>

                                    <div
                                        class="forum-topic-meta">

                             <span class="forum-reply-author">
                                        👤
                                    
                                        <span>
                                            ${escapeForumHtml(
                                                reply.authorName
                                            )}
                                        </span>
                                    
                                        <span class="forum-user-level">
                                            ${escapeForumHtml(
                                                getForumUserLevel(
                                                    reply.authorId
                                                ).name
                                            )}
                            </span>
                                    </span>

                                        <span>
                                            🕒
                                            ${formatForumDate(
                                                reply.createdAt
                                            )}
                                        </span>

                                    </div>

                                     <div class="forum-reply-actions">
                                        <button
                                            type="button"
                                            class="forum-like-button ${
                                                Array.isArray(reply.likeUserIds) &&
                                                currentUser?.id &&
                                                reply.likeUserIds.some(
                                                    (userId) =>
                                                        String(userId) ===
                                                        String(currentUser.id)
                                                )
                                                    ? "is-liked"
                                                    : ""
                                            }"
                                            data-action="like-reply"
                                            data-topic-id="${topic.id}"
                                            data-reply-id="${reply.id}"
                                        >
                                            👍
                                            ${
                                                Array.isArray(reply.likeUserIds)
                                                    ? reply.likeUserIds.length
                                                    : 0
                                            }
                                        </button>
                                    </div>

                                    ${
                                        currentUser?.id &&
                                        String(currentUser.id) === String(reply.authorId)
                                            ? `

                                            <button
                                            type="button"
                                            class="forum-reply-edit"
                                            data-action="edit-reply"
                                            data-topic-id="${topic.id}"
                                            data-reply-id="${reply.id}"
                                        >
                                            ✏️ Редагувати
                                        </button>

                                                <button
                                                    type="button"
                                                    class="forum-reply-delete"
                                                    data-action="delete-reply"
                                                    data-topic-id="${topic.id}"
                                                    data-reply-id="${reply.id}"
                                                >
                                                    🗑 Видалити
                                                </button>
                                            `
                                            : ""
                                    }

                                </article>
                            `
                        )
                        .join("")
            }
        </div>

        ${
            currentUser
                ? `
                    <form id="replyForm">

                        <label>
                            Твоя відповідь

                            <textarea
                                id="replyText"
                                rows="4"
                                maxlength="1500"
                                placeholder="Напиши відповідь..."
                                required>
                            </textarea>
                        </label>

                        <button
                            type="submit"
                            class="gold-btn">
                            Відповісти
                        </button>

                    </form>
                `
                : `
                    <p class="empty-message">
                        Увійди в акаунт, щоб відповісти.
                    </p>
                `
        }
    `;

    const replyForm =
        document.getElementById("replyForm");

    if (replyForm) {
        replyForm.addEventListener(
            "submit",
            (event) => {
                event.preventDefault();

                addTopicReply(topic.id);
            }
        );
    }

    openForumModal(topicViewModal);
}

/* ===== ЛАЙК ВІДПОВІДІ ===== */
async function toggleReplyLike(
    topicId,
    replyId
) {
    const currentUser =
        getCurrentForumUser();

    if (!currentUser?.id) {
        alert(
            "Увійди в акаунт, щоб поставити лайк."
        );
        return;
    }

    const topic =
        topics.find(
            (item) =>
                String(item.id) ===
                String(topicId)
        );

    if (!topic) {
        return;
    }

    const reply =
        topic.replies.find(
            (item) =>
                String(item.id) ===
                String(replyId)
        );

    if (!reply) {
        return;
    }

    if (
        String(reply.authorId) ===
        String(currentUser.id)
    ) {
        alert(
            "Не можна лайкати власну відповідь."
        );
        return;
    }

    const token =
        localStorage.getItem(
            "royalGarageToken"
        );

    if (!token) {
        alert(
            "Сесія не знайдена. Увійди ще раз."
        );
        return;
    }

    try {
        const response = await fetch(
            `/api/forum/replies/${replyId}/like`,
            {
                method: "POST",
                headers: {
                    Authorization:
                        `Bearer ${token}`
                }
            }
        );

        const data =
            await response.json();

        if (!response.ok) {
            alert(
                data.message ||
                "Не вдалося змінити лайк."
            );
            return;
        }

        await loadForumTopics();

        openTopicView(topic.id);

    } catch (error) {
        console.error(
            "Forum reply like request error:",
            error
        );

        alert(
            "Не вдалося з’єднатися із сервером."
        );
    }
}
topicViewBody.addEventListener(
    "click",
    (event) => {

        const editTopicButton =
            event.target.closest(
                '[data-action="edit-topic"]'
            );

        if (editTopicButton) {
            openTopicEditor(
                editTopicButton.dataset.topicId
            );
            return;
        }

        const deleteTopicButton =
            event.target.closest(
                '[data-action="delete-topic"]'
            );

        if (deleteTopicButton) {
            deleteForumTopic(
                deleteTopicButton.dataset.topicId
            );
            return;
        }

        const deleteButton =
        event.target.closest(
            '[data-action="delete-reply"]'
        );
    
    if (deleteButton) {
        deleteForumReply(
            deleteButton.dataset.topicId,
            deleteButton.dataset.replyId
        );
    
        return;
    }

    const editButton =
    event.target.closest(
        '[data-action="edit-reply"]'
    );

if (editButton) {
    editForumReply(
        editButton.dataset.topicId,
        editButton.dataset.replyId
    );

    return;
}

        const likeButton =
            event.target.closest(
                '[data-action="like-reply"]'
            );

        if (!likeButton) {
            return;
        }

        toggleReplyLike(
            likeButton.dataset.topicId,
            likeButton.dataset.replyId
        );
    }
);


/* ===== ДОДАВАННЯ ВІДПОВІДІ ===== */

async function addTopicReply(topicId) {
    const currentUser =
        getCurrentForumUser();

    if (!currentUser?.id) {
        alert(
            "Увійди в акаунт, щоб відповісти."
        );

        return;
    }

    const replyInput =
        document.getElementById("replyText");

    const text =
        replyInput.value.trim();

    if (!text) {
        alert("Напиши текст відповіді.");
        return;
    }

    const topic = topics.find(
        (item) =>
            String(item.id) ===
            String(topicId)
    );

    if (!topic) {
        alert("Тему не знайдено.");
        return;
    }

    if (!Array.isArray(topic.replies)) {
        topic.replies = [];
    }

    const token =
    localStorage.getItem(
        "royalGarageToken"
    );

if (!token) {
    alert(
        "Сесія не знайдена. Увійди ще раз."
    );
    return;
}

try {
    const response = await fetch(
        `/api/forum/topics/${topic.id}/replies`,
        {
            method: "POST",
            headers: {
                "Content-Type":
                    "application/json",

                Authorization:
                    `Bearer ${token}`
            },
            body: JSON.stringify({
                content: text
            })
        }
    );

    const data =
        await response.json();

    if (!response.ok) {
        alert(
            data.message ||
            "Не вдалося додати відповідь."
        );
        return;
    }

    replyInput.value = "";

    await loadForumTopics();

    openTopicView(topic.id);

} catch (error) {
    console.error(
        "Create forum reply error:",
        error
    );

    alert(
        "Не вдалося з’єднатися із сервером."
    );
  }

}

async function deleteForumReply(
    topicId,
    replyId
) {
    const currentUser =
        getCurrentForumUser();

    if (!currentUser?.id) {
        alert(
            "Увійди в акаунт."
        );
        return;
    }

    const topic =
        topics.find(
            (item) =>
                String(item.id) ===
                String(topicId)
        );

    if (!topic) {
        return;
    }

    const reply =
        topic.replies.find(
            (item) =>
                String(item.id) ===
                String(replyId)
        );

    if (!reply) {
        return;
    }

    if (
        String(reply.authorId) !==
        String(currentUser.id)
    ) {
        alert(
            "Видалити відповідь може лише її автор."
        );
        return;
    }

    const confirmed = confirm(
        "Видалити цю відповідь?"
    );

    if (!confirmed) {
        return;
    }

    const token =
        localStorage.getItem(
            "royalGarageToken"
        );

    if (!token) {
        alert(
            "Сесія не знайдена. Увійди ще раз."
        );
        return;
    }

    try {
        const response = await fetch(
            `/api/forum/replies/${replyId}`,
            {
                method: "DELETE",
                headers: {
                    Authorization:
                        `Bearer ${token}`
                }
            }
        );

        const data =
            await response.json();

        if (!response.ok) {
            alert(
                data.message ||
                "Не вдалося видалити відповідь."
            );
            return;
        }

        await loadForumTopics();

        const updatedTopic =
            topics.find(
                (item) =>
                    String(item.id) ===
                    String(topicId)
            );

        if (updatedTopic) {
            openTopicView(updatedTopic.id);
        }

    } catch (error) {
        console.error(
            "Forum reply delete request error:",
            error
        );

        alert(
            "Не вдалося з’єднатися із сервером."
        );
    }
}

async function editForumReply(
    topicId,
    replyId
) {
    const currentUser =
        getCurrentForumUser();

    if (!currentUser?.id) {
        alert(
            "Увійди в акаунт."
        );
        return;
    }

    const topic =
        topics.find(
            (item) =>
                String(item.id) ===
                String(topicId)
        );

    if (!topic) {
        return;
    }

    const reply =
        topic.replies.find(
            (item) =>
                String(item.id) ===
                String(replyId)
        );

    if (!reply) {
        return;
    }

    if (
        String(reply.authorId) !==
        String(currentUser.id)
    ) {
        alert(
            "Редагувати відповідь може лише її автор."
        );
        return;
    }

    const newText = prompt(
        "Редагувати відповідь:",
        reply.text
    );

    if (newText === null) {
        return;
    }

    const text =
        newText.trim();

    if (!text) {
        alert(
            "Відповідь не може бути порожньою."
        );
        return;
    }

    if (text === reply.text) {
        return;
    }

    const token =
        localStorage.getItem(
            "royalGarageToken"
        );

    if (!token) {
        alert(
            "Сесія не знайдена. Увійди ще раз."
        );
        return;
    }

    try {
        const response = await fetch(
            `/api/forum/replies/${replyId}`,
            {
                method: "PATCH",
                headers: {
                    "Content-Type":
                        "application/json",
                    Authorization:
                        `Bearer ${token}`
                },
                body: JSON.stringify({
                    content: text
                })
            }
        );

        const data =
            await response.json();

        if (!response.ok) {
            alert(
                data.message ||
                "Не вдалося відредагувати відповідь."
            );
            return;
        }

        await loadForumTopics();

        const updatedTopic =
            topics.find(
                (item) =>
                    String(item.id) ===
                    String(topicId)
            );

        if (updatedTopic) {
            openTopicView(
                updatedTopic.id
            );
        }

    } catch (error) {
        console.error(
            "Forum reply edit request error:",
            error
        );

        alert(
            "Не вдалося з’єднатися із сервером."
        );
    }
}


/* ===== СТВОРЕННЯ ТЕМИ ===== */

openTopicButton.addEventListener(
    "click",
    () => {
        const currentUser =
            getCurrentForumUser();

        if (!currentUser?.id) {
            alert(
                "Увійди в акаунт, щоб створити тему."
            );

            return;
        }

        resetTopicEditor();
        openForumModal(topicModal);
    }
);

topicForm.addEventListener(
    "submit",
    async (event) => {
        event.preventDefault();

        const currentUser =
            getCurrentForumUser();

        if (!currentUser?.id) {
            alert(
                "Увійди в акаунт, щоб зберегти тему."
            );
            return;
        }

        const title =
            topicTitle.value.trim();

        const category =
            topicCategory.value;

        const text =
            topicText.value.trim();

        if (!title || !category || !text) {
            alert("Заповни всі поля.");
            return;
        }

        const token =
            localStorage.getItem(
                "royalGarageToken"
            );

        if (!token) {
            alert(
                "Сесія не знайдена. Увійди ще раз."
            );
            return;
        }

        const topicIdBeingEdited =
            editingTopicId;

        const requestUrl =
            topicIdBeingEdited
                ? `/api/forum/topics/${topicIdBeingEdited}`
                : "/api/forum/topics";

        const requestMethod =
            topicIdBeingEdited
                ? "PATCH"
                : "POST";

        if (topicSubmitButton) {
            topicSubmitButton.disabled = true;
        }

        try {
            const response = await fetch(
                requestUrl,
                {
                    method: requestMethod,

                    headers: {
                        "Content-Type":
                            "application/json",

                        Authorization:
                            `Bearer ${token}`
                    },

                    body: JSON.stringify({
                        title,
                        category,
                        content: text,
                        attachment:
                            selectedTopicAttachment
                    })
                }
            );

            const data =
                await response.json();

            if (!response.ok) {
                alert(
                    data.message ||
                    (
                        topicIdBeingEdited
                            ? "Не вдалося відредагувати тему."
                            : "Не вдалося створити тему."
                    )
                );
                return;
            }

            closeForumModal(topicModal);

            if (topicIdBeingEdited) {
                clearForumTopicUrl();
            }

            await loadForumTopics();

            if (topicIdBeingEdited) {
                const updatedTopic = topics.find(
                    (item) =>
                        String(item.id) ===
                        String(topicIdBeingEdited)
                );

                resetTopicEditor();

                if (updatedTopic) {
                    openTopicView(updatedTopic.id);
                }

                alert("Зміни збережено.");
                return;
            }

            if (typeof gtag === "function") {
                gtag("event", "create_forum_topic", {
                    topic_id: data.topic?.id || "",
                    category: category
                });
            }

            resetTopicEditor();
            alert("Тему збережено в базі.");

        } catch (error) {
            console.error(
                "Save forum topic error:",
                error
            );

            alert(
                "Не вдалося з’єднатися із сервером."
            );
        } finally {
            if (topicSubmitButton) {
                topicSubmitButton.disabled = false;
            }
        }
    }
);

/* ===== ВИДАЛЕННЯ ТЕМИ ===== */

async function deleteForumTopic(topicId) {
    const currentUser =
        getCurrentForumUser();

    const topic = topics.find(
        (item) =>
            String(item.id) ===
            String(topicId)
    );

    if (!topic) {
        return;
    }

    if (
        !currentUser?.id ||
        String(currentUser.id) !==
            String(topic.authorId)
    ) {
        alert(
            "Видалити тему може лише її автор."
        );
        return;
    }

    const confirmed = confirm(
        `Видалити тему "${topic.title}"?`
    );

    if (!confirmed) {
        return;
    }

    const token =
        localStorage.getItem(
            "royalGarageToken"
        );

    if (!token) {
        alert(
            "Сесія не знайдена. Увійди ще раз."
        );
        return;
    }

    try {
        const response = await fetch(
            `/api/forum/topics/${topicId}`,
            {
                method: "DELETE",
                headers: {
                    Authorization:
                        `Bearer ${token}`
                }
            }
        );

        const data =
            await response.json();

        if (!response.ok) {
            alert(
                data.message ||
                "Не вдалося видалити тему."
            );
            return;
        }

        closeForumModal(topicViewModal);
        clearForumTopicUrl();
        await loadForumTopics();

        alert("Тему видалено.");

    } catch (error) {
        console.error(
            "Forum topic delete error:",
            error
        );

        alert(
            "Не вдалося з’єднатися із сервером."
        );
    }
}

/* ===== КНОПКИ В СПИСКУ ТЕМ ===== */

forumTopics.addEventListener(
    "click",
    (event) => {
        const button = event.target.closest(
            "[data-action][data-topic-id]"
        );

        if (!button) {
            return;
        }

        const topicId =
            button.dataset.topicId;

        if (
            button.tagName === "A"
        ) {
            event.preventDefault();
        }

        if (button.dataset.action === "open") {
            openTopicView(topicId);
        }

        if (button.dataset.action === "edit") {
            openTopicEditor(topicId);
        }

        if (button.dataset.action === "delete") {
            deleteForumTopic(topicId);
        }
    }
);


if (topicAttachmentInput) {
    topicAttachmentInput.addEventListener(
        "change",
        handleTopicAttachmentSelection
    );
}

if (removeTopicAttachment) {
    removeTopicAttachment.addEventListener(
        "click",
        clearTopicAttachment
    );
}


/* ===== ПОШУК І ФІЛЬТР ===== */

forumSearch.addEventListener(
    "input",
    renderForumTopics
);

forumCategoryFilter.addEventListener(
    "change",
    renderForumTopics
);


/* ===== ЗАКРИТТЯ МОДАЛЬНИХ ВІКОН ===== */

document
    .querySelectorAll("[data-close-modal]")
    .forEach((button) => {
        button.addEventListener(
            "click",
            () => {
                closeForumModal(
                    button.closest(".modal")
                );
            }
        );
    });

closeTopicViewModal.addEventListener(
    "click",
    () => {
        closeForumModal(topicViewModal);
        clearForumTopicUrl();
    }
);

document
    .querySelectorAll(".modal")
    .forEach((modal) => {
        modal.addEventListener(
            "click",
            (event) => {
                if (event.target === modal) {
                    closeForumModal(modal);

                    if (
                        modal === topicViewModal
                    ) {
                        clearForumTopicUrl();
                    }
                }
            }
        );
    });

document.addEventListener(
    "keydown",
    (event) => {
        if (event.key !== "Escape") {
            return;
        }

        closeForumModal(topicModal);
        closeForumModal(topicViewModal);
        clearForumTopicUrl();
    }
);


/* ===== ЗАПУСК ===== */

loadForumTopics();
/* ===== СОЦІАЛЬНІ ФУНКЦІЇ ФОРУМУ ===== */
let forumFollowing=new Set();
let forumNotifications=[];
function forumSocialActions(topic){
    const me=getCurrentForumUser();
    const liked=Boolean(me?.id && topic.likeUserIds.some(id=>String(id)===String(me.id)));
    const following=forumFollowing.has(String(topic.authorId));
    const own=me?.id && String(me.id)===String(topic.authorId);
    return `<div class="forum-social-actions">
        <button type="button" data-forum-social="like" data-topic-id="${escapeForumHtml(topic.id)}" class="forum-social-button ${liked?'is-liked':''}" aria-pressed="${liked}">♥ ${topic.likeUserIds.length}</button>
        ${!own?`<button type="button" data-forum-social="follow" data-author-id="${escapeForumHtml(topic.authorId)}" class="forum-social-button">${following?'✓ Підписаний':'+ Підписатися'} · ${topic.followersCount}</button>`:`<span class="forum-social-muted">Підписники: ${topic.followersCount}</span>`}
    </div>`;
}
async function forumSocialRequest(path){
    const token=localStorage.getItem('royalGarageToken');
    if(!token){alert('Увійди в акаунт Royal Garage.');return false;}
    try{
        const response=await fetch(path,{method:'POST',headers:{Authorization:`Bearer ${token}`}});
        const data=await response.json();
        if(!response.ok) throw new Error(data.message||'Не вдалося виконати дію.');
        await loadForumSocial();
        await loadForumTopics();
        const topicId=new URLSearchParams(location.search).get('topicId');
        if(topicId) openTopicView(topicId);
        return true;
    }catch(error){alert(error.message);return false;}
}
document.addEventListener('click',event=>{
    const button=event.target.closest('[data-forum-social]');
    if(!button)return;
    if(button.dataset.forumSocial==='like') forumSocialRequest(`/api/forum/topics/${encodeURIComponent(button.dataset.topicId)}/like`);
    if(button.dataset.forumSocial==='follow') forumSocialRequest(`/api/forum/authors/${encodeURIComponent(button.dataset.authorId)}/follow`);
});
async function loadForumSocial(){
    const token=localStorage.getItem('royalGarageToken');
    if(!token)return;
    try{
        const response=await fetch('/api/forum/social',{headers:{Authorization:`Bearer ${token}`}});
        if(!response.ok)return;
        const data=await response.json();
        forumFollowing=new Set((data.following||[]).map(String));
        forumNotifications=data.notifications||[];
        const count=forumNotifications.filter(n=>!n.is_read).length;
        const bell=document.getElementById('forumBell');
        if(bell)bell.textContent=`🔔 ${count||''}`;
    }catch(error){console.warn('Forum notifications:',error);}
}
async function openForumNotifications(){
    const box=document.getElementById('forumNotifications');
    if(!box)return;
    await loadForumSocial();
    box.hidden=!box.hidden;
    if(box.hidden)return;
    box.innerHTML=forumNotifications.length?forumNotifications.map(n=>`<div class="forum-notification"><span>${escapeForumHtml(n.actor_name||'Користувач')}: ${escapeForumHtml(n.message)}</span>${n.topic_id?` <a href="forum.html?topicId=${encodeURIComponent(n.topic_id)}">Відкрити</a>`:''}</div>`).join(''):'<p>Нових сповіщень немає.</p>';
    const token=localStorage.getItem('royalGarageToken');
    if(token)await fetch('/api/forum/notifications/read',{method:'POST',headers:{Authorization:`Bearer ${token}`}});
    await loadForumSocial();
}
document.getElementById('forumBell')?.addEventListener('click',openForumNotifications);
loadForumSocial().then(()=>renderForumTopics());
setInterval(loadForumSocial,45000);

// Enable Web Push only after explicit user interaction.
function forumUrlBase64ToUint8(base64) {
    const padded=base64+'='.repeat((4-base64.length%4)%4);
    const raw=atob(padded.replace(/-/g,'+').replace(/_/g,'/'));
    return Uint8Array.from(raw, ch=>ch.charCodeAt(0));
}
async function forumEnablePush() {
    const token=localStorage.getItem('royalGarageToken');
    if(!token){alert('Увійди в акаунт, щоб увімкнути сповіщення.');return;}
    if(!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)){
        alert('Цей браузер не підтримує Web Push.');return;
    }
    try {
        const config=await (await fetch('/api/forum/push/public-key')).json();
        if(!config.enabled || !config.publicKey){alert('Push ще не налаштовано на сервері.');return;}
        const permission=await Notification.requestPermission();
        if(permission!=='granted'){alert('Дозвіл на сповіщення не надано.');return;}
        const registration=await navigator.serviceWorker.register('/sw.js',{scope:'/'});
        const subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:forumUrlBase64ToUint8(config.publicKey)});
        const response=await fetch('/api/forum/push/subscribe',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({subscription:subscription.toJSON()})});
        if(!response.ok) throw new Error((await response.json()).message||'Не вдалося зберегти підписку.');
        alert('Push-сповіщення ввімкнено!');
    }catch(error){console.error('Forum push:',error);alert(error.message||'Помилка підключення Push.');}
}
document.getElementById('forumEnablePush')?.addEventListener('click',forumEnablePush);

function renderTopicGallery(topic) {
 const items=(topic.attachment?.items||[topic.attachment]).filter(a=>a?.data);
 return '<div class="rg-fit-topic-gallery" style="display:flex;overflow-x:auto;overflow-y:hidden;align-items:flex-start;position:relative;scroll-snap-type:x mandatory;gap:8px;width:100%">'+items.map(a=>'<div style="flex:0 0 100%;width:100%;max-width:100%;min-width:0;align-self:flex-start;scroll-snap-align:start">'+(a.type==="video"?'<video controls playsinline preload="metadata" style="width:100%;height:auto;max-height:560px;object-fit:contain;display:block" src="'+escapeForumHtml(a.data)+'"></video>':'<img class="forum-topic-image" style="width:100%;height:auto;max-height:560px;object-fit:contain;display:block" loading="lazy" src="'+escapeForumHtml(a.data)+'" alt="Фото публікації">')+'</div>').join("")+'</div>';
}

function fitActiveGallery(gallery){const update=()=>{if(!gallery.clientWidth)return;const slides=Array.from(gallery.children);const active=slides.reduce((best,node)=>Math.abs(node.offsetLeft-slides[0].offsetLeft-gallery.scrollLeft)<Math.abs(best.offsetLeft-slides[0].offsetLeft-gallery.scrollLeft)?node:best,slides[0]);if(!active)return;const h=active.getBoundingClientRect().height;if(h>0)gallery.style.height=Math.ceil(h)+"px";};gallery.addEventListener("scroll",update,{passive:true});gallery.addEventListener("load",update,true);gallery.addEventListener("loadedmetadata",update,true);if(typeof ResizeObserver!=="undefined"){const observer=new ResizeObserver(update);Array.from(gallery.children).forEach(node=>observer.observe(node));}requestAnimationFrame(update);}
;(()=>{const scan=()=>document.querySelectorAll(".rg-fit-topic-gallery:not([data-fit-ready])").forEach(g=>{g.dataset.fitReady="1";fitActiveGallery(g);});const start=()=>{scan();new MutationObserver(scan).observe(document.body,{childList:true,subtree:true});};if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();})();