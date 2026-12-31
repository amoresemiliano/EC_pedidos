<?php
require_once 'db_connect.php';
require_once 'auth.php';
startAppSession();
$method = $_SERVER['REQUEST_METHOD'];
if ($method === 'GET') {
    $user = currentAppUser($pdo);
    if (!$user) jsonResponse(['success' => false], 401);
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
    jsonResponse(['success' => true, 'user' => $user, 'csrf' => $_SESSION['csrf']]);
}
if ($method !== 'POST') jsonResponse(['error' => 'Método no soportado'], 405);
$data = getJsonInput();
if (($data['action'] ?? '') === 'logout') {
    requireAppUser($pdo);
    $_SESSION = [];
    session_destroy();
    jsonResponse(['success' => true]);
}
if (!isset($data['username'], $data['password'])) {
    jsonResponse(['success' => false, 'message' => 'Faltan credenciales'], 400);
}
$active = catalogStatusAvailable($pdo, 'users') ? ' AND is_active = 1' : '';
$stmt = $pdo->prepare('SELECT id, username, password, name, role FROM users WHERE username = ?' . $active);
$stmt->execute([$data['username']]);
$user = $stmt->fetch();
if (!$user || !password_verify($data['password'], $user['password'])) {
    jsonResponse(['success' => false, 'message' => 'Usuario o contraseña incorrectos'], 401);
}
session_regenerate_id(true);
$_SESSION = ['user_id' => $user['id'], 'csrf' => bin2hex(random_bytes(32))];
unset($user['password']);
jsonResponse(['success' => true, 'user' => $user, 'csrf' => $_SESSION['csrf']]);
