<?php
// Cookies are scoped to this installation (production and test do not share sessions).
function startAppSession() {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $path = rtrim(dirname(dirname($_SERVER['SCRIPT_NAME'])), '/') . '/';
    session_name('EC_PEDIDOS_SESSION');
    session_set_cookie_params([
        'lifetime' => 0, 'path' => $path, 'secure' => true,
        'httponly' => true, 'samesite' => 'Strict'
    ]);
    ini_set('session.use_strict_mode', '1');
    session_start();
}
function currentAppUser($pdo) {
    startAppSession();
    if (empty($_SESSION['user_id'])) return null;
    $stmt = $pdo->prepare('SELECT id, username, name, role FROM users WHERE id = ?');
    $stmt->execute([$_SESSION['user_id']]);
    return $stmt->fetch() ?: null;
}
function requireAppUser($pdo, $admin = false) {
    $user = currentAppUser($pdo);
    if (!$user) jsonResponse(['error' => 'Inicia sesión nuevamente.'], 401);
    if ($admin && $user['role'] !== 'admin') jsonResponse(['error' => 'Permiso de administrador requerido.'], 403);
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        if (empty($_SESSION['csrf']) || !hash_equals($_SESSION['csrf'], $token)) {
            jsonResponse(['error' => 'Sesión no válida. Vuelve a iniciar sesión.'], 403);
        }
    }
    return $user;
}
function catalogStatusAvailable($pdo, $table) {
    if (!in_array($table, ['providers', 'products'], true)) return false;
    return (bool) $pdo->query("SHOW COLUMNS FROM `$table` LIKE 'is_active'")->fetch();
}
function setCatalogStatus($pdo, $table, $data) {
    if (!catalogStatusAvailable($pdo, $table)) {
        jsonResponse(['error' => 'Aún no se ha habilitado el estado en la base de datos.'], 409);
    }
    $id = filter_var($data['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if (!$id || !isset($data['is_active']) || !in_array($data['is_active'], [0, 1], true)) {
        jsonResponse(['error' => 'Estado o ID no válido.'], 400);
    }
    $stmt = $pdo->prepare("UPDATE `$table` SET is_active = ? WHERE id = ?");
    $stmt->execute([$data['is_active'], $id]);
    jsonResponse(['success' => true]);
}
