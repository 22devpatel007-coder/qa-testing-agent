'use strict';

class TodoPage {
  constructor(page) {
    this.page = page;
    this.newTodoInput = page.getByPlaceholder('What needs to be done?');
    this.todoItems = page.getByRole('listitem').filter({
      has: page.getByRole('checkbox', { name: 'Toggle Todo' }),
    });
    this.allFilter = page.getByRole('link', { name: 'All', exact: true });
    this.activeFilter = page.getByRole('link', { name: 'Active', exact: true });
    this.completedFilter = page.getByRole('link', { name: 'Completed', exact: true });
    this.clearCompletedButton = page.getByRole('button', { name: 'Clear completed' });
    this.remainingCounter = page.getByText(/\b\d+\s+items?\s+left\b/);
  }

  async open() {
    await this.page.goto('./');
  }

  async addTodo(text) {
    await this.newTodoInput.fill(text);
    await this.newTodoInput.press('Enter');
  }

  todoItem(text) {
    return this.todoItems.filter({ hasText: text });
  }

  async toggleTodo(text) {
    await this.todoItem(text).getByRole('checkbox', { name: 'Toggle Todo' }).click();
  }

  async editTodo(oldText, newText) {
    const item = this.todoItem(oldText);
    await item.dblclick();
    const editBox = this.page.getByRole('textbox', { name: 'Edit' });
    await editBox.fill(newText);
    await editBox.press('Enter');
  }

  async deleteTodo(text) {
    const item = this.todoItem(text);
    await item.hover();
    await item.getByRole('button', { name: 'Delete' }).click();
  }
}

module.exports = { TodoPage };
