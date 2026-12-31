<?php
require_once 'db_connect.php';
require_once 'auth.php';

$method = $_SERVER['REQUEST_METHOD'];
$user = requireAppUser($pdo, $method !== 'GET');
$data = getJsonInput();
$statusAvailable = catalogStatusAvailable($pdo, 'list_options');
$statusField = $statusAvailable ? 'is_active' : 'NULL';
$activeWhere = ($statusAvailable && $user['role'] !== 'admin') ? ' AND is_active = 1' : '';
if ($method === 'PUT' && array_key_exists('is_active', $data ?? [])) {
    setCatalogStatus($pdo, 'list_options', $data);
}
$listTypes = ['families','categories','subcategories','units','payment_methods'];

switch ($method) {
    case 'GET':
        // Obtener listas dinámicas
        if(isset($_GET['type'])) {
            $type = $_GET['type'];
            $stmt = $pdo->prepare('SELECT id, value as name, ' . $statusField . ' AS is_active FROM list_options WHERE list_type = ?' . $activeWhere . ' ORDER BY value');
            $stmt->execute([$type]);
            jsonResponse($stmt->fetchAll());
        } else {
            // Obtener todas agrupadas
            $stmt = $pdo->query('SELECT list_type, id, value as name, ' . $statusField . ' AS is_active FROM list_options WHERE 1=1' . $activeWhere . ' ORDER BY value');
            $all = $stmt->fetchAll();
            $grouped = [];
            foreach($all as $row) {
                if(!isset($grouped[$row['list_type']])) {
                    $grouped[$row['list_type']] = [];
                }
                $grouped[$row['list_type']][] = ['id' => $row['id'], 'name' => $row['name'], 'is_active' => $row['is_active']];
            }
            jsonResponse($grouped);
        }
        break;

    case 'POST':
        // Crear nueva opción en la lista
        if (!in_array($data['list_type'] ?? '', $listTypes, true) || !isset($data['value']) || trim($data['value']) === '') {
            jsonResponse(['error' => 'Tipo de lista y valor son requeridos'], 400);
        }

        try {
            $stmt = $pdo->prepare('INSERT INTO list_options (list_type, value) VALUES (?, ?)');
            $stmt->execute([
                $data['list_type'],
                $data['value']
            ]);
            jsonResponse(['success' => true, 'id' => $pdo->lastInsertId()], 201);
        } catch (\PDOException $e) {
            // Ignorar duplicados o devolver error
            jsonResponse(['error' => 'Error al añadir valor, posiblemente duplicado'], 400);
        }
        break;

    case 'PUT':
        $id = filter_var($data['id'] ?? null, FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
        $type = $data['list_type'] ?? '';
        $value = trim($data['value'] ?? '');
        if (!$id || !in_array($type, $listTypes, true) || $value === '') jsonResponse(['error'=>'Datos de lista incompletos.'],400);
        // Catalog values are strings, so preserve existing catalog associations when renaming.
        // Historical order units are deliberately never updated.
        $fields = [
            'families'=>[['products','family'],['providers','family']],
            'categories'=>[['products','category']],
            'subcategories'=>[['products','subcategory']],
            'units'=>[['products','unit']],
            'payment_methods'=>[['providers','payment']]
        ];
        try {
            $pdo->beginTransaction();
            $stmt = $pdo->prepare('SELECT value FROM list_options WHERE id = ? AND list_type = ? FOR UPDATE');
            $stmt->execute([$id,$type]);
            $old = $stmt->fetch();
            if (!$old) { $pdo->rollBack(); jsonResponse(['error'=>'La opción no existe.'],404); }
            $stmt = $pdo->prepare('UPDATE list_options SET value = ? WHERE id = ? AND list_type = ?');
            $stmt->execute([$value,$id,$type]);
            foreach ($fields[$type] as $mapping) {
                list($table,$column) = $mapping;
                $stmt = $pdo->prepare("UPDATE `$table` SET `$column` = ? WHERE `$column` = ?");
                $stmt->execute([$value,$old['value']]);
            }
            $pdo->commit();
            jsonResponse(['success'=>true]);
        } catch (PDOException $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            jsonResponse(['error'=>'No se pudo renombrar la opción; comprueba que no exista otra igual.'],400);
        }
        break;

    case 'DELETE':
        // Eliminar opción (e.g. forma de pago)
        if (!isset($data['id'])) {
            jsonResponse(['error' => 'ID es requerido'], 400);
        }

        $stmt = $pdo->prepare('DELETE FROM list_options WHERE id = ?');
        $stmt->execute([$data['id']]);
        jsonResponse(['success' => true]);
        break;

    default:
        jsonResponse(['error' => 'Método no soportado'], 405);
}
?>