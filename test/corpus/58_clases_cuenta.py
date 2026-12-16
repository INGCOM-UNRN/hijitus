class Cuenta:
    # Atributo de clase: lo comparten todas las cuentas.
    banco = "Banco del Sur"
    tasa = 0.05

    def __init__(self, titular, saldo=0):
        self.titular = titular
        self.saldo = saldo
        self.movimientos = []

    def depositar(self, monto):
        if monto <= 0:
            return False
        self.saldo += monto
        self.movimientos.append(monto)
        return True

    def extraer(self, monto):
        if monto > self.saldo:
            print("Saldo insuficiente")
            return False
        self.saldo -= monto
        self.movimientos.append(-monto)
        return True

    def interes(self):
        return self.saldo * Cuenta.tasa


class Vacia:
    pass


c = Cuenta("Ana", 100)
c.depositar(50)
c.extraer(500)
c.extraer(30)
print(c.titular, c.saldo, c.movimientos)
print(Cuenta.banco, round(c.interes(), 2))
v = Vacia()
v.nota = "se agregan atributos al objeto"
print(v.nota)
