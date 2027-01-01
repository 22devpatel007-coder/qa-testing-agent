'use strict';

const { test, expect } = require('@playwright/test');
const { TodoPage } = require('../pages/TodoPage');

function uniqueTodo(label) {
  return `[AUTO-TEST] ${label} ${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

test.describe('TodoMVC management @regression', () => {
  test('S1 positive: adds unique todo items and updates counter @smoke', async ({ page }) => {
    const todoPage = new TodoPage(page);
    const first = uniqueTodo('Buy milk');
    const second = uniqueTodo('Write tests');

    await todoPage.open();
    await todoPage.addTodo(first);
    await todoPage.addTodo(second);

    await expect(todoPage.todoItems).toHaveCount(2);
    await expect(todoPage.todoItem(first)).toBeVisible();
    await expect(todoPage.todoItem(second)).toBeVisible();
    await expect(todoPage.remainingCounter).toContainText('2 items left');
  });

  test('S2 positive: completes a todo and filters Active vs Completed', async ({ page }) => {
    const todoPage = new TodoPage(page);
    const doneItem = uniqueTodo('Done task');
    const openItem = uniqueTodo('Open task');

    await todoPage.open();
    await todoPage.addTodo(doneItem);
    await todoPage.addTodo(openItem);
    await todoPage.toggleTodo(doneItem);

    await expect(todoPage.remainingCounter).toContainText('1 item left');

    await todoPage.activeFilter.click();
    await expect(todoPage.todoItems).toHaveCount(1);
    await expect(todoPage.todoItem(openItem)).toBeVisible();

    await todoPage.completedFilter.click();
    await expect(todoPage.todoItems).toHaveCount(1);
    await expect(todoPage.todoItem(doneItem)).toBeVisible();

    await todoPage.allFilter.click();
    await expect(todoPage.todoItems).toHaveCount(2);
  });

  test('S3 negative: ignores empty and whitespace-only todos', async ({ page }) => {
    const todoPage = new TodoPage(page);
    await todoPage.open();

    await todoPage.addTodo('');
    await todoPage.addTodo('   ');

    await expect(todoPage.todoItems).toHaveCount(0);
    await expect(todoPage.remainingCounter).toBeHidden();
  });

  test('S4 edge: edits an existing todo on double-click', async ({ page }) => {
    const todoPage = new TodoPage(page);
    const original = uniqueTodo('Draft');
    const updated = uniqueTodo('Published');

    await todoPage.open();
    await todoPage.addTodo(original);
    await todoPage.editTodo(original, updated);

    await expect(todoPage.todoItem(original)).toHaveCount(0);
    await expect(todoPage.todoItem(updated)).toBeVisible();
  });

  test('S5 edge: persists todos across page reload', async ({ page }) => {
    const todoPage = new TodoPage(page);
    const persisted = uniqueTodo('Reload check');

    await todoPage.open();
    await todoPage.addTodo(persisted);
    await todoPage.toggleTodo(persisted);

    await page.reload();

    await expect(todoPage.todoItems).toHaveCount(1);
    await expect(todoPage.todoItem(persisted).getByRole('checkbox', { name: 'Toggle Todo' })).toBeChecked();
  });

  test('S6 edge: deletes a todo and clears completed items', async ({ page }) => {
    const todoPage = new TodoPage(page);
    const keepItem = uniqueTodo('Keep');
    const deleteItem = uniqueTodo('Delete');
    const doneItem = uniqueTodo('Clear');

    await todoPage.open();
    await todoPage.addTodo(keepItem);
    await todoPage.addTodo(deleteItem);
    await todoPage.addTodo(doneItem);

    await todoPage.deleteTodo(deleteItem);
    await expect(todoPage.todoItem(deleteItem)).toHaveCount(0);

    await todoPage.toggleTodo(doneItem);
    await todoPage.clearCompletedButton.click();

    await expect(todoPage.todoItems).toHaveCount(1);
    await expect(todoPage.todoItem(keepItem)).toBeVisible();
  });
});
