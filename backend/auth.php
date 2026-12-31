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
    $active = catalogStatusAvailable($pdo, 'users') ? ' AND is_active = 1' : '';
    $stmt = $pdo->prepare('SELECT id, username, name, role FROM users WHERE id = ?' . $active);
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
function schemaColumnAvailable($pdo, $table, $column) {
    $allowed = ['providers'=>['is_active'], 'products'=>['is_active'], 'users'=>['is_active'], 'list_options'=>['is_active'], 'order_items'=>['unit_price']];
    if (!isset($allowed[$table]) || !in_array($column, $allowed[$table], true)) return false;
    return (bool) $pdo->query("SHOW COLUMNS FROM `$table` LIKE '$column'")->fetch();
}
function catalogStatusAvailable($pdo, $table) {
    return schemaColumnAvailable($pdo, $table, 'is_active');
}
function setCatalogStatus($pdo, $table, $data) {
    if (!catalogStatusAvailable($pdo, $table)) {
        jsonResponse(['error' => 'Aún no se ha habilitado el estado en la base de datos.'], 409);
    }
    $id = filter_var($data['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    if (!$id || !isset($data['is_active']) || !in_array($data['is_active'], [0, 1], true)) {
        jsonResponse(['error' => 'Estado o ID no válido.'], 400);
    }
    if ($table === 'users' && $data['is_active'] === 0 && $id === (int)($_SESSION['user_id'] ?? 0)) {
        jsonResponse(['error' => 'No puedes desactivar tu propia cuenta de administrador.'], 409);
    }
    $stmt = $pdo->prepare("SELECT id FROM `$table` WHERE id = ?");
    $stmt->execute([$id]);
    if (!$stmt->fetch()) jsonResponse(['error' => 'El registro no existe.'], 404);
    $stmt = $pdo->prepare("UPDATE `$table` SET is_active = ? WHERE id = ?");
    $stmt->execute([$data['is_active'], $id]);
    jsonResponse(['success' => true]);
}
